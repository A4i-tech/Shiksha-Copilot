require("dotenv").config();
const mongoose = require("mongoose");
const BaseManager = require("./base.manager");
const UserDao = require("../dao/user.dao");
const SchoolDao = require("../dao/school.dao");
const {
  getClasswithGroupedSubjects,
} = require("../aggregation/user.aggregation");
const formatApiReponse = require("../helper/response");
const exportExcel = require("../helper/excel.export.helper");
const { refreshProfileImageIfExpired } = require("../helper/profile.helper");
const AppError = require("../helper/app.error");
const { sectionId } = require("../helper/section.helper");
const ExcelJS = require("exceljs");
const { sendWelcomeSMS } = require("../services/variform.service");
const { MESSAGES } = require("../config/constants");
const escapeRegExp = require("lodash/escapeRegExp");
const ClassDao = require("../dao/school.class.dao");
const Role = require("../models/role.model");
const School = require("../models/school.model");
const User = require("../models/user.model");
const { bulkUploadSchema } = require("../validations/user.validation");
const { getRolePermissions, getPermission, schoolDependency } = require("../helper/permission.helper");
const { dependencyMatches, assertCanAssign, assignmentDependencyFilter, hasAssignmentScope, isDependencyAllowed, isResourceAllowed, scopeFilter, permissionScopeFilter, intersectFilters } = require("../helper/scope.helper");
const { ORGANISATION_SCOPE_TYPES } = require("../config/role.scope");
const logger = require("../config/loggers");
const AuditLog = require("../models/audit.log.model");
const startAuditJob = require("../helper/audit.job.helper");
const { uploadToStorage } = require("../services/storage.service");

const emptyTeacherProfile = () => ({ facilities: [], classes: [], isProfileCompleted: false });

async function prepareAssignments(input, actor, current, teacher, permission) {
  const roles = await Role.find({ _id: { $in: input.map((assignment) => assignment.roleId) }, isDeleted: false });
  const roleById = new Map(roles.map((role) => [String(role._id), role]));
  if (roleById.size !== new Set(input.map((assignment) => assignment.roleId)).size) throw new AppError("One or more selected roles do not exist. Remove the missing role or pick an existing role and save again.", 400);
  const currentById = new Map(current.map((assignment) => [String(assignment._id), assignment]));
  const currentIds = new Set(current.map((assignment) => String(assignment._id)));
  const grants = getRolePermissions(actor.roles);
  const superuser = actor.roles.some((assignment) => !assignment.role.isDeleted && assignment.role.isSuperUser);
  const seen = new Set();
  const assignments = [];
  let school;
  for (const assignment of input) {
    if (assignment._id && !currentIds.has(assignment._id)) throw new AppError("One of the role assignments does not belong to this user. Reload the user and save again.", 400);
    const role = roleById.get(assignment.roleId);
    const existing = assignment._id && currentById.get(assignment._id);
    const unchanged = existing && String(existing.role._id) === assignment.roleId
      && (["GLOBAL", "UNBOUND"].includes(role.scopeType) ? assignment.dep == null : dependencyMatches(role.scopeType, existing.dep, assignment.dep));
    if (superuser && role.scopeType === "GLOBAL" && assignment.dep) throw new AppError("A role with GLOBAL scope cannot have a school or other dependency. Clear the dependency and save again.", 400);
    const dep = unchanged ? existing.dep : superuser && role.scopeType === "GLOBAL" ? null : await assertCanAssign(grants, role, assignment.dep, permission);
    const key = `${assignment.roleId}:${JSON.stringify(dep)}`;
    if (seen.has(key)) throw new AppError("This user already has that role at that scope. Remove the duplicate and save again.", 409);
    seen.add(key);
    const next = { role: role._id, dep };
    if (assignment._id) next._id = assignment._id;
    assignments.push(next);
    if (role.scopeType === "SCHOOL") {
      if (teacher && school && String(school) !== String(dep)) throw new AppError("A teacher can have role assignments at one school only. Keep one school and remove the others.", 400);
      if (!school) school = dep;
    }
  }
  return { assignments, school };
}

const BULK_LIMIT = 500;
const BULK_LIMIT_MESSAGE = "Change at most 500 teachers at a time. Remove some teachers and try again.";
const BULK_UNEXPECTED_MESSAGE = "The server could not change this user. Try this user again later.";
const NOT_IN_SCOPE = "No user in your scope matches this entry. Check the phone number and try again.";

async function canAccessUser(grants, permissions, user) {
  if (user.profiles.teacher) {
    const school = await School.findById(schoolDependency(user.roles)).lean();
    return [].concat(permissions).some((permission) => isResourceAllowed(grants, permission, school));
  }
  for (const permission of [].concat(permissions)) {
    const access = await Promise.all(user.roles.map(async (assignment) => assignment.role.scopeType === "SCHOOL"
      ? isResourceAllowed(grants, permission, await School.findById(assignment.dep).lean())
      : isDependencyAllowed(grants, permission, assignment.role.scopeType, assignment.dep)));
    if (access.every(Boolean)) return true;
  }
  return false;
}

function keepStoredSectionAndRoom(incoming, stored = []) {
  const classKey = (item) => [item.board, item.medium, item.class, item.subject, item.sem].join("|");
  const taken = {};
  return incoming.map((item) => {
    if ("section" in item || "room" in item) return item;
    const key = classKey(item);
    const match = stored.filter((storedItem) => classKey(storedItem) === key)[taken[key] = (taken[key] ?? -1) + 1];
    return match ? { ...item, section: match.section, room: match.room } : item;
  });
}

async function canManageUser(grants, permission, user) {
  const access = await Promise.all(user.roles.map(async (assignment) => {
    const dep = assignment.role.scopeType === "SCHOOL" ? await School.findById(assignment.dep).lean() : assignment.dep;
    return hasAssignmentScope(grants, permission, assignment.role, dep);
  }));
  return access.every(Boolean);
}

class UserManager extends BaseManager {
  constructor() {
    super(new UserDao());
    this.schoolDao = new SchoolDao();
    this.classDao = new ClassDao();
  }

  async validateTeacherClassAssignments(classes, school, stored = []) {
    if (!classes?.length) return;
    const key = (c) => JSON.stringify([c.board, c.medium, c.class, c.name, c.subject, c.sem]);
    const storedKeys = new Set(stored.map(key));
    const curriculum = await this.classDao.getGroupClassesByBoard(school);

    for (const assignment of classes) {
      if (storedKeys.has(key(assignment))) continue;
      const board = curriculum.find((item) => item._id === assignment.board);
      const medium = board?.medium.find((item) => !item.isDeleted && item.medium === assignment.medium);
      const standard = medium?.classDetails.find((item) => item.standard === assignment.class);
      const subject = board?.subjects.find((item) => item._id === assignment.name)?.subjects.find((item) =>
        !item.isDeleted && item.subjectName === assignment.subject && item.sem === assignment.sem
        && (!item.applicableClasses.length || item.applicableClasses.includes(assignment.class))
      );

      if (!standard || !subject) {
        throw new AppError(`Class ${assignment.class}, subject ${assignment.subject}, board ${assignment.board}, and medium ${assignment.medium} are not a valid curriculum assignment for this school`, 400);
      }
    }
  }

  async create(req) {
    const { identity, roles, profiles } = req.body;
    const existingUser = await this.dao.getByPhone(identity.phone);

    if (existingUser)
      return { success: false, message: "Phone already exists!" };

    const prepared = await prepareAssignments(roles, req.user, [], Boolean(profiles.teacher), "user.create");

    if (profiles.teacher) {
      if (!prepared.school) throw new AppError("A teacher needs a role assignment at one school. Add a school role assignment and save again.", 400);
      await this.validateTeacherClassAssignments(profiles.teacher.classes, prepared.school);
    }

    const result = await this.dao.create({ identity, roles: prepared.assignments, profiles });

    sendWelcomeSMS(identity.phone, identity.name).catch((error) => {
      logger.warn("Welcome SMS failed", { userId: String(result._id), error: error.message });
    });

    return { success: true, data: result, message: "User created" };
  }

  async bulkChangeRole(pairs, actor) {
    if (pairs.length > BULK_LIMIT) throw new AppError(BULK_LIMIT_MESSAGE, 400);
    const roleIds = [...new Set(pairs.map((pair) => pair.roleId))];
    if (await Role.countDocuments({ _id: { $in: roleIds }, scopeType: "SCHOOL", isDeleted: false }) !== roleIds.length) {
      throw new AppError("Pick a school-level role and try again.", 400);
    }
    const grants = getRolePermissions(actor.roles);
    const superuser = actor.roles.some((assignment) => !assignment.role.isDeleted && assignment.role.isSuperUser);
    const affectedIds = [];
    const failed = [];
    for (const { userId, roleId, row } of pairs) {
      try {
        const user = await this.dao.getById(userId);
        if (!user || !superuser && !await canManageUser(grants, "user.edit", user)) throw new AppError(NOT_IN_SCOPE, 404);
        if (!user.profiles.teacher || user.roles.length !== 1) throw new AppError("This user is not a teacher with one school role. Change the role on the user page instead.", 400);
        const [assignment] = user.roles;
        if (String(assignment.role._id) === roleId) throw new AppError("This user already has this role. No change was made.", 400);
        const result = await this.update(userId, { roles: [{ _id: String(assignment._id), roleId, dep: String(assignment.dep) }] }, actor);
        if (!result.success) throw new AppError(result.message, 400);
        affectedIds.push(user._id);
      } catch (error) {
        const expected = error instanceof AppError;
        if (!expected) logger.error("Bulk role change failed for a user", { userId: String(userId), row, stack: error.stack });
        failed.push({ row, userId, message: expected ? error.message : BULK_UNEXPECTED_MESSAGE });
      }
    }
    const audit = await AuditLog.create({
      eventType: "Teachers Role Change",
      status: affectedIds.length ? "success" : "failure",
      userId: actor._id,
      name: actor.identity.name,
      metadata: { processedRows: pairs.length, roleIds, affectedIds },
    });
    return { updated: affectedIds.length, failed, auditId: audit._id };
  }

  async bulkRun(userIds, eventType, actor, permission, apply) {
    const ids = [...new Set(userIds.map((id) => String(id).toLowerCase()))];
    if (ids.length > BULK_LIMIT) throw new AppError(BULK_LIMIT_MESSAGE, 400);
    const grants = getRolePermissions(actor.roles);
    const superuser = actor.roles.some((assignment) => !assignment.role.isDeleted && assignment.role.isSuperUser);
    const affectedIds = [];
    const failed = [];
    const users = new Map((await this.dao.getByIds(ids)).map((found) => [String(found._id), found]));
    for (const userId of ids) {
      try {
        if (userId === String(actor._id)) throw new AppError("You cannot change your own account. Ask another admin to do it.", 403);
        const user = users.get(userId);
        if (!user || !superuser && !await canManageUser(grants, permission, user)) throw new AppError("No user in your scope matches this entry. Refresh the list and try again.", 404);
        if (!user.profiles.teacher) throw new AppError("This user is not a teacher. Change this account on the user page instead.", 400);
        await apply(user);
        affectedIds.push(user._id);
      } catch (error) {
        const expected = error instanceof AppError;
        if (!expected) logger.error("Bulk user change failed for a user", { eventType, userId, stack: error.stack });
        failed.push({ userId, message: expected ? error.message : BULK_UNEXPECTED_MESSAGE });
      }
    }
    await AuditLog.create({
      eventType,
      status: affectedIds.length ? "success" : "failure",
      userId: actor._id,
      name: actor.identity.name,
      metadata: { processedRows: ids.length, affectedIds },
    });
    return { updated: affectedIds.length, failed };
  }

  async bulkDelete(userIds, actor) {
    return this.bulkRun(userIds, "Teachers Delete", actor, "user.delete", async (user) => {
      if (user.isDeleted) throw new AppError("This user is already deleted. No change was made.", 400);
      await this.dao.delete(user._id);
    });
  }

  async bulkEdit(userIds, { schoolId, isActive }, actor) {
    const targetSchool = schoolId?.toLowerCase();
    const grants = getRolePermissions(actor.roles);
    return this.bulkRun(userIds, "Teachers Edit", actor, isActive === undefined ? "user.edit" : "user.delete", async (user) => {
      const statusChange = isActive !== undefined && user.isDeleted === isActive;
      if (isActive !== undefined && !statusChange && !targetSchool) throw new AppError(`This user is already ${isActive ? "active" : "inactive"}. No change was made.`, 400);
      let assignment;
      let school;
      if (targetSchool) {
        if (user.roles.length !== 1) throw new AppError("This teacher does not have exactly one school role. Change the school on the user page instead.", 400);
        [assignment] = user.roles;
        const sameSchool = String(assignment.dep) === targetSchool;
        if (sameSchool && !statusChange) throw new AppError("This user is already at this school. No change was made.", 400);
        if (!sameSchool) {
          school = await this.schoolDao.getOne({ _id: targetSchool });
          if (!school) throw new AppError("The selected school does not exist. Pick an existing school and try again.", 400);
          if (!hasAssignmentScope(grants, "role.assign", assignment.role, school) || !isResourceAllowed(grants, "user.edit", school)) throw new AppError("You can only assign roles inside your own scope. Choose a school or region you manage.", 403);
          if (school.isDeleted) throw new AppError("The selected school is deactivated. Pick an active school and try again.", 400);
        }
      }
      const movesSchool = assignment && String(assignment.dep) !== targetSchool;
      if (statusChange && isActive) {
        const activeSchool = school ?? await this.schoolDao.getOne({ _id: targetSchool ?? schoolDependency(user.roles) });
        if (!activeSchool) throw new AppError("This teacher's school does not exist. Ask an admin to fix the school role assignment.", 400);
        if (activeSchool.isDeleted) throw new AppError("This teacher's school is deactivated. Activate the school first and try again.", 400);
      }
      if (movesSchool) {
        const result = await this.update(user._id, { roles: [{ _id: String(assignment._id), roleId: String(assignment.role._id), dep: targetSchool }] }, actor);
        if (!result.success) throw new AppError(result.message, 400);
      }
      if (statusChange) await this.dao.update(user._id, { isDeleted: !isActive });
    });
  }

  async bulkChangeRoleImport(fileBuffer, actor) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(fileBuffer);
    const worksheet = workbook.getWorksheet(1);
    if (worksheet?.name !== "teacher-role") throw new AppError("Invalid template: Sheet name should be 'teacher-role'. Download the template and try again.", 400);
    const headers = worksheet.getRow(1).values.slice(1).map((header) => header?.toString().toLowerCase());
    if (headers[0] !== "phone" || headers[1] !== "role") throw new AppError("Invalid template: Column headers should be 'phone' and 'role'. Download the template and try again.", 400);

    if (worksheet.actualRowCount - 1 > 500) throw new AppError("The file has more than 500 rows. Split it into files of 500 rows or fewer and try again.", 400);
    const rows = [];
    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const phone = row.getCell(1).text.replace(/\s+/g, "").replace(/^\+?91(?=\d{10}$)/, "");
      const role = row.getCell(2).text.trim();
      if (phone || role) rows.push({ row: rowNumber, phone, role });
    });
    if (!rows.length) throw new AppError("The file has no rows. Add one teacher per row and try again.", 400);

    const roleByName = new Map((await Role.find({ isDeleted: false, scopeType: "SCHOOL" }).select("_id name")).map((role) => [role.name.toLowerCase(), role]));
    const userByPhone = new Map((await User.find({ "identity.phone": { $in: rows.map((row) => row.phone) } }).select("_id identity.phone").lean()).map((user) => [user.identity.phone, user]));
    const seen = new Set();
    const errors = [];
    const pairs = [];
    for (const { row, phone, role } of rows) {
      const missing = !phone ? "Phone is missing. Enter the teacher's phone number." : !role ? "Role is missing. Enter a school role name such as Power Teacher." : null;
      if (missing) {
        errors.push({ row, message: missing });
        continue;
      }
      const found = roleByName.get(role.toLowerCase());
      const user = userByPhone.get(phone);
      const message = !found ? `Unknown school role '${role}'` : !user ? NOT_IN_SCOPE : seen.has(phone) ? `Duplicate phone ${phone} in the file` : null;
      if (message) {
        errors.push({ row, message });
        continue;
      }
      seen.add(phone);
      pairs.push({ row, userId: user._id, roleId: String(found._id) });
    }

    const result = await this.bulkChangeRole(pairs, actor);
    errors.push(...result.failed);
    errors.sort((a, b) => a.row - b.row);
    let errorUrl;
    if (errors.length) {
      errorUrl = await exportExcel({
        filename: `Teacher-Role-Error-Log-${actor._id}-${Date.now()}`,
        worksheets: [{
          name: "Validation Errors",
          rows: errors,
          columns: [{ header: "Row Number", key: "row", width: 15 }, { header: "Error Message", key: "message", width: 50 }],
          toRow: (error) => error,
        }],
      });
      await AuditLog.findByIdAndUpdate(result.auditId, { logUrl: errorUrl });
    }
    return { success: result.updated > 0, message: `Role change completed: ${result.updated} updated, ${errors.length} failed.`, errorUrl };
  }

  async getProfileById(id, grants, actorId) {
    const user = await this.dao.getById(id);
    if (!user) throw new AppError("User is outside your scope", 403);
    const permission = String(id) === String(actorId) ? "profile.view" : "user.view";
    if (!await canAccessUser(grants, permission, user)) throw new AppError("User is outside your scope", 403);

    const plainUser = user.toObject();
    delete plainUser.roles;

    // Refresh profile image SAS URL if expired
    await refreshProfileImageIfExpired(plainUser, (id, updates) => this.dao.update(id, updates));

    if (!user.profiles.teacher) return { success: true, data: plainUser, message: "Profile retrieved successfully" };

    const school = schoolDependency(user.roles);
    plainUser.school = await this.schoolDao.getById(school);
    const groupByBoards = await this.classDao.getGroupClassesByBoard(school);
    const groupedClasseswithSubjects = await getClasswithGroupedSubjects(id);

    plainUser.profiles.teacher.classes = groupedClasseswithSubjects.map((classItem) => {
      const board = groupByBoards.find((item) => item._id === classItem.board);
      const medium = board.medium.find((item) => item.medium === classItem.medium);
      const standard = medium.classDetails.find((item) => item.standard === classItem.class);

      return {
        board: classItem.board,
        class: classItem.class,
        sem: classItem.sem,
        subject: classItem.name,
        medium: classItem.medium,
        section: classItem.section,
        room: classItem.room,
        sectionId: sectionId(school, classItem.board, classItem.medium, classItem.class, classItem.section, classItem.name),
        subjectDetails: classItem.subjects,
        boysStrength: classItem.boysStrength ?? standard.boysStrength,
        girlsStrength: classItem.girlsStrength ?? standard.girlsStrength,
      };
    });

    return {
      success: true,
      data: plainUser,
      message: "Teacher profile retreived successfully",
    };
  }

  async getByPhone(req) {
    let data = await this.dao.getByPhone(req.body.phone);
    if (!data) return formatApiReponse(true, "", null);
    const permission = String(data._id) === String(req.user._id) ? "profile.view" : "user.view";
    if (!await canAccessUser(req.permissions, permission, data)) throw new AppError("User is outside your scope", 403);
    return formatApiReponse(true, "", data);
  }

  async update(id, payload, actor) {
    const user = await this.dao.getById(id);
    if (!user) return formatApiReponse(false, "User not found", null);
    if (payload.roles && String(id) === String(actor._id)) throw new AppError("You cannot change your own role assignments. Ask another admin to change them.", 403);
    const action = "user.edit";
    const grants = getRolePermissions(actor.roles);
    const superuser = actor.roles.some((assignment) => !assignment.role.isDeleted && assignment.role.isSuperUser);
    if (!superuser && !await canManageUser(grants, action, user)) throw new AppError("User is not below your scope", 403);

    if (payload.identity?.phone) {
      const duplicate = await this.dao.getByPhone(payload.identity.phone);
      if (duplicate && String(duplicate._id) !== String(id)) {
        return formatApiReponse(false, "Phone number already exists!", null);
      }
    }

    const prepared = payload.roles && await prepareAssignments(payload.roles, actor, user.roles, Boolean(user.profiles.teacher || payload.profiles?.teacher), "role.assign");
    const schoolRemoved = Boolean(user.profiles.teacher && prepared && !prepared.school);
    const schoolChanged = Boolean(user.profiles.teacher && prepared && prepared.school && String(prepared.school) !== schoolDependency(user.roles));
    if (schoolChanged && !isResourceAllowed(grants, action, await this.schoolDao.getById(prepared.school))) throw new AppError("User is outside your scope", 403);
    if (payload.profiles?.teacher?.classes) {
      payload.profiles.teacher.classes = keepStoredSectionAndRoom(payload.profiles.teacher.classes, user.toObject().profiles.teacher?.classes);
    }
    if (payload.profiles?.teacher?.classes && !schoolRemoved && !schoolChanged) {
      await this.validateTeacherClassAssignments(payload.profiles.teacher.classes, prepared?.school ?? schoolDependency(user.roles), user.profiles.teacher?.classes);
    }

    let forceRelogin = false;
    if (payload.identity) {
      forceRelogin ||= payload.identity.phone && payload.identity.phone !== user.identity.phone;
      Object.assign(user.identity, payload.identity);
    }
    if (payload.roles) {
      const current = user.roles.map((assignment) => `${assignment._id}:${assignment.role._id}:${JSON.stringify(assignment.dep)}`);
      const next = prepared.assignments.map((assignment) => `${assignment._id}:${assignment.role}:${JSON.stringify(assignment.dep)}`);
      forceRelogin ||= current.length !== next.length || current.some((assignment) => !next.includes(assignment));
      user.roles = prepared.assignments;
    }
    for (const [type, profile] of Object.entries(payload.profiles || {})) Object.assign(user.profiles[type] ||= type === "teacher" ? emptyTeacherProfile() : {}, profile);
    if (schoolRemoved) {
      user.profiles.teacher = undefined;
    } else if (schoolChanged) {
      user.profiles.teacher.isProfileCompleted = false;
      user.profiles.teacher.classes = [];
    } else if (prepared?.school && !user.profiles.teacher && !user.profiles.admin) {
      user.profiles.teacher = emptyTeacherProfile();
    }
    if (forceRelogin) user.isLoginAllowed = false;

    await user.save();
    return formatApiReponse(true, MESSAGES.UPDATE_SUCCESS, user.identity.phone);
  }

  async bulkUpload(fileBuffer, userId, userName, permissions) {
    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(fileBuffer);
      const worksheet = workbook.getWorksheet(1);

      if (!worksheet) {
        return { success: false, message: "No worksheet found in the file." };
      }

      const expectedSheetName = "teacher";
      if (worksheet.name !== expectedSheetName) {
        return {
          success: false,
          message: "Invalid template: Sheet name should be 'teacher'.",
        };
      }

      const expectedHeaders = ["name", "phone", "diseCode", "role"];
      const actualHeaders = worksheet
        .getRow(1)
        .values.slice(1)
        .map((header) => header?.toString().toLowerCase());

      if (expectedHeaders.some((header, index) => header.toLowerCase() !== actualHeaders[index])) {
        return { success: false, message: "Invalid template: Column headers do not match expected headers." };
      }

      const worksheetData = [];

      worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
        if (rowNumber === 1) return;

        const isEmptyRow = row.values.every(
          (cell) => cell === null || cell === undefined || cell === ""
        );
        if (isEmptyRow) return;

        const rowData = {
          rowNumber,
          name: row.getCell(1).value?.toString(),
          phone: row.getCell(2).value?.toString(),
          school: row.getCell(3).value?.toString(),
          role: row
            .getCell(4)
            .value?.toString()
            ?.split("|")
            .map((role) => role.trim()),
        };

        worksheetData.push(rowData);
      });

      if (!worksheetData.length) return { success: false, message: "No data to process." };

      const roleByName = new Map((await Role.find({ isDeleted: false, scopeType: "SCHOOL" }).select("_id name scopeType")).map((role) => [role.name.toLowerCase(), role]));
      const existingPhones = new Set((await User.find({ "identity.phone": { $in: worksheetData.map((row) => String(row.phone)) } }).select("identity.phone").lean()).map((user) => user.identity.phone));
      const schoolById = new Map((await School.find({ schoolId: { $in: worksheetData.map((row) => Number(row.school)) } }).lean()).map((school) => [school.schoolId, school]));
      const phoneNumbers = new Set();
      const validationErrors = [];
      const users = [];

      for (const row of worksheetData) {
        const roles = row.role.map((role) => roleByName.get(String(role).toLowerCase()));
        if (roles.some((role) => !role)) {
          validationErrors.push({ row: row.rowNumber, message: `Unknown role in: ${row.role.join("|")}` });
          continue;
        }

        const phone = String(row.phone);
        if (phoneNumbers.has(phone)) {
          validationErrors.push({ row: row.rowNumber, message: `Duplicate phone number ${phone} found within the file` });
          continue;
        }
        phoneNumbers.add(phone);

        if (existingPhones.has(phone)) {
          validationErrors.push({ row: row.rowNumber, message: `Phone number ${phone} already exists` });
          continue;
        }

        const school = schoolById.get(Number(row.school));
        if (!school) {
          validationErrors.push({ row: row.rowNumber, message: `School with diseCode ${row.school} does not exist` });
          continue;
        }
        if (roles.some((role) => !hasAssignmentScope(permissions, "user.import", role, school))) {
          validationErrors.push({ row: row.rowNumber, message: `School with diseCode ${row.school} is outside your scope` });
          continue;
        }

        const user = {
          identity: { name: row.name, phone },
          roles: roles.map((role) => ({ roleId: String(role._id), dep: String(school._id) })),
          profiles: { teacher: emptyTeacherProfile() },
        };
        const { error } = bulkUploadSchema.validate(user);
        if (error) {
          validationErrors.push({ row: row.rowNumber, message: error.message });
          continue;
        }
        user.roles = user.roles.map((assignment) => ({ role: assignment.roleId, dep: school._id }));
        users.push(user);
      }

      let errorUrl;
      if (validationErrors.length) {
        errorUrl = await exportExcel({
          filename: `Teacher-Error-Log-${userId}-${Date.now()}`,
          worksheets: [{
            name: "Validation Errors",
            rows: validationErrors,
            columns: [
              { header: "Row Number", key: "row", width: 15 },
              { header: "Error Message", key: "message", width: 50 },
            ],
            toRow: (error) => error,
          }],
        });
        await AuditLog.create({ eventType: "Teachers Import", status: "failure", logUrl: errorUrl, userId, name: userName });
      }

      if (!users.length) return { success: false, message: "Bulk upload failed validation.", errorUrl };

      const insertedUsers = await User.insertMany(users);
      await Promise.all(insertedUsers.map((user) => sendWelcomeSMS(user.identity.phone, user.identity.name).catch((error) => {
        logger.warn("Welcome SMS failed", { userId: String(user._id), error: error.message });
      })));

      const successCount = insertedUsers.length;
      const failureCount = users.length - successCount;
      const uploadUrl = await exportExcel({
        filename: `Bulk-Upload-Summary-${userId}-${Date.now()}`,
        worksheets: [{
          name: "Upload Summary",
          rows: [{ totalRecords: users.length, successCount, failureCount }],
          columns: [
            { header: "Total Records", key: "totalRecords", width: 20 },
            { header: "Success Count", key: "successCount", width: 20 },
            { header: "Failure Count", key: "failureCount", width: 20 },
          ],
          toRow: (summary) => summary,
        }],
      });
      await AuditLog.create({ eventType: "Teachers Import", status: "success", logUrl: uploadUrl, userId, name: userName });

      return { success: true, message: `Bulk upload completed: ${successCount} imported, ${failureCount} failed.` };
    } catch (err) {
      console.log("Error --> UserManager -> BulkUpload()", err);
      return { success: false, message: err.message, error: err };
    }
  }

  async getById(userId, grants, actorId) {
    const user = await this.dao.getById(userId);
    if (!user) {
      return { success: false, message: "User not found" };
    }
    const permission = String(userId) === String(actorId) ? "profile.view" : "user.view";
    if (!await canAccessUser(grants, permission, user)) throw new AppError("User is outside your scope", 403);
    return { success: true, data: user };
  }

  async setProfile(user, profileData) {
    if (profileData.classes?.length) {
      const stored = (await this.dao.getById(user._id)).toObject().profiles.teacher?.classes;
      profileData.classes = keepStoredSectionAndRoom(profileData.classes, stored);
      await this.validateTeacherClassAssignments(profileData.classes, schoolDependency(user.roles), stored);
    }
    const updatedUser = await this.dao.setProfile(user._id, profileData);
    if (!updatedUser) {
      return formatApiReponse(false, "Teaching profile not found", null);
    }
    const { roles, ...data } = updatedUser.toObject();
    return formatApiReponse(true, "Saved Teacher Info!", data);
  }

  async uploadProfileImage(userId, file) {
    let user = await this.dao.getById(userId);
    if (!user) return { success: false, message: "Teacher not found" };

    const expireLimit = 5 * 24 * 60 * 60;
    const filePath = await uploadToStorage(file.buffer, `${userId}_photo`, file.mimetype);

    user = await this.dao.update(userId, { profileImage: filePath, profileImageExpiresIn: parseInt(Date.now() / 1000) + expireLimit });
    if (!user) return { success: false, message: "Failed to update image!", data: null };

    const { roles, ...data } = user.toObject();
    return { success: true, message: "Image uploaded successfully!", data };
  }

  async removeProfileImage(userId) {
    let user = await this.dao.getById(userId);
    if (!user) {
      return { success: false, message: "Teacher not found" };
    }

    user = await this.dao.update(user._id, {
      profileImage: "",
      profileImageExpiresIn: parseInt(Date.now() / 1000),
    });

    if (!user) {
      return { success: false, message: "Failed to remove profile!" };
    }

    const { roles, ...data } = user.toObject();
    return { success: true, message: "Profile Image removed sucessfully!", data };
  }

  async activate(userId, grants, superuser) {
    const user = await this.dao.getById(userId);
    if (!user) {
      return formatApiReponse(false, "Teacher not found", null);
    }
    if (!superuser && !await canManageUser(grants, "user.delete", user)) throw new AppError("User is not below your scope", 403);
    if (user.profiles.teacher && (await this.schoolDao.getOne({ _id: schoolDependency(user.roles) })).isDeleted) {
      return formatApiReponse(
        false,
        "Cannot activate user since school is deactivated!",
        null
      );
    }

    if (!user.isDeleted) {
      return formatApiReponse(false, "Teacher is already active", null);
    }

    const updatedUser = await this.dao.update(userId, {
      isDeleted: false,
    });
    return formatApiReponse(
      true,
      "Teacher activated successfully",
      updatedUser.identity.name
      );
  }

  async deactivate(userId, grants, superuser) {
    const user = await this.dao.getById(userId);

    if (!user) {
      return formatApiReponse(false, "Teacher not found", null);
    }
    if (!superuser && !await canManageUser(grants, "user.delete", user)) throw new AppError("User is not below your scope", 403);
    if (user.isDeleted) {
      return formatApiReponse(false, "Teacher is already inactive", null);
    }
    const updatedUser = await this.dao.update(userId, {
      isDeleted: true,
    });

    return formatApiReponse(
      true,
      "Teacher deactivated successfully",
      updatedUser.identity.name
    );
  }

  async updatePreferredLanguage(userId, preferredLanguage) {
    const user = await this.dao.getById(userId);

    if (!user) return formatApiReponse(false, "User not found", null);

    await this.dao.update(userId, { preferredLanguage });

    return formatApiReponse(true, "Language updated successfully", null);
  }

  async export(req) {
    const userId = String(req.user._id);
    const userName = req.user.identity.name;

    try {
      const {
        filter = {},
        sortBy = "createdAt",
        sortOrder = "desc",
        search,
        includeDeleted,
      } = req.query;
      const sortOrderObject =
        sortOrder === "desc" ? { [sortBy]: -1 } : { [sortBy]: 1 };

      const searchFilter = {};

      if (search) {
        const searchFields = ["identity.name", "identity.phone"];

        searchFilter.$or = searchFields.map((field) => ({
          [field]: { $regex: new RegExp(escapeRegExp(search), "i") },
        }));
      }

      let mergedFilter = intersectFilters(filter, searchFilter);
      mergedFilter = intersectFilters(mergedFilter, permissionScopeFilter(req.permissions, "user.export", "school"));

      let status = {};

      if (includeDeleted === "2") {
        status = { isDeleted: true };
      } else if (includeDeleted === "0") {
        status = { isDeleted: false };
      }
      const auditLog = await startAuditJob("Teachers Export", userId, userName, async (onProgress) => exportExcel({
        filename: `Teacher-Export-${userId}--${Date.now()}`,
        onProgress,
        worksheets: [{
          name: "Users",
          rows: await this.dao.getCursor(mergedFilter, sortOrderObject, status),
          columns: [
            { header: "Teacher Name", key: "teacherName", width: 30 },
            { header: "School Name", key: "schoolName", width: 30 },
            { header: "Phone Number", key: "phoneNumber", width: 15 },
            { header: "Roles", key: "roles", width: 30 },
            { header: "Status of Teacher", key: "teacherStatus", width: 15 },
            { header: "Training Status", key: "trainingStatus", width: 15 },
          ],
          toRow: (user) => ({
            teacherName: user.identity.name,
            schoolName: user.school.name,
            phoneNumber: user.identity.phone,
            roles: user.roles.filter((assignment) => assignment.role.scopeType === "SCHOOL").map((assignment) => assignment.role.name).join(", "),
            teacherStatus: user.isDeleted ? "Inactive" : "Active",
            trainingStatus: user.trainingStatus === "trained" ? "Trained" : "Untrained",
          }),
        }],
      }));

      return formatApiReponse(true, "Teacher export started.", { auditLogId: auditLog._id });
    } catch (err) {
      return formatApiReponse(false, err.message, err);
    }
  }

  async getAll({ page, limit, filters, sort, status, permissions, permission }) {
    let processedFilters = { ...filters };
    const scopes = getPermission(permissions, permission);
    if (!scopes) throw new AppError("You do not have permission to do this. Ask an admin to grant the permission.", 403);
    let serverScope;
    if (filters.profileType === "admin") {
      if (scopes.some((scope) => scope.scopeType === "GLOBAL")) {
        serverScope = {};
      } else {
        const roles = await Role.find({ isDeleted: false }).select("_id scopeType").lean();
        const allowed = [];
        for (const scope of scopes) {
          if (scope.scopeType === "UNBOUND") {
            allowed.push({ role: { $in: roles.filter((role) => role.scopeType === "UNBOUND").map((role) => role._id) }, dep: { $exists: false } });
            continue;
          }
          const scopeIndex = ORGANISATION_SCOPE_TYPES.indexOf(scope.scopeType);
          for (const scopeType of ORGANISATION_SCOPE_TYPES.slice(scopeIndex)) {
            const roleIds = roles.filter((role) => role.scopeType === scopeType).map((role) => role._id);
            if (scopeType === "SCHOOL") {
              const schoolIds = await School.distinct("_id", scopeFilter([scope]));
              allowed.push({ role: { $in: roleIds }, dep: { $in: schoolIds } });
            } else {
              allowed.push({ role: { $in: roleIds }, ...assignmentDependencyFilter(scope.scopeType, scope.dep) });
            }
          }
        }
        serverScope = { $nor: [{ roles: { $elemMatch: { $nor: allowed } } }] };
      }
    } else {
      serverScope = scopeFilter(scopes, "school");
    }
    processedFilters = intersectFilters(processedFilters, serverScope);
    let data = await this.dao.getAll(page, limit, processedFilters, sort, status);
    return formatApiReponse(true, "", data);
  }


  async delete(req) {
    const user = await this.dao.getById(req.params.id);
    if (!user) return formatApiReponse(false, "User not found", null);
    if (!req.user.roles.some((assignment) => !assignment.role.isDeleted && assignment.role.isSuperUser) && !await canManageUser(req.permissions, "user.delete", user)) throw new AppError("User is not below your scope", 403);
    return formatApiReponse(true, "", await this.dao.delete(req.params.id));
  }
}

module.exports = UserManager;
