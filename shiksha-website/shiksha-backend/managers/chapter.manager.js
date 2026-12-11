const mongoose = require("mongoose");
const ExcelJS = require("exceljs");
const ChapterDao = require("../dao/chapter.dao");
const MasterSubjectDao = require("../dao/master.subject.dao");
const BaseManager = require("./base.manager");
const {
  subjectRegex,
  boardRegex,
  mediumRegex,
  orderNumberRegex,
  standardRegex,
  titleRegex,
} = require("../helper/data.helper");
const formatApiReponse = require("../helper/response");
const AppError = require("../helper/app.error");
const { buildIdOrNameResolver } = require("../helper/id.or.name.resolver");
const { formatSubject, getSemester } = require('../helper/formatter');
const Chapter = require("../models/chapter.model");
const MasterSubject = require("../models/master.subject.model");
const MasterLesson = require("../models/master.lesson.model");
const MasterResource = require("../models/master.resource.model");
const Question = require("../models/question.model");
const User = require("../models/user.model");
const { CONTENT_STATUS, CONTENT_CURATOR_ROLE_ID } = require("../constants/content-status");
const { stateWord } = require("../helper/content.state");
const { textProblem, duplicates } = require("../validations/bulk.validation.helpers");
const {
  buildIndexPath,
  checkBatch,
  checkRow,
  identityKey,
  orderKey,
} = require("../validations/chapter.bulk.validation");

const EXPORT_LIMIT = 10000;
const CSV_COLUMNS = ["Board", "Class", "Medium", "Subject", "Chapter", "Assigned curator", "Curation status", "Submission date", "Approval status", "Last updated"];

// Ends the open assignment entry, so one pipeline update can close it and append the next.
const closeOpenAssignment = (now) => ({
  $map: {
    input: { $ifNull: ["$assignmentHistory", []] },
    as: "entry",
    in: {
      $cond: [
        { $eq: ["$$entry.unassignedAt", null] },
        { $mergeObjects: ["$$entry", { unassignedAt: now }] },
        "$$entry",
      ],
    },
  },
});

const draftOnly = (id) => ({ _id: id, isDeleted: true, status: CONTENT_STATUS.DRAFT });
const normalize = (text) => text.trim().toLowerCase();
const timestamp = (date) => (date ? new Date(date).toISOString() : "");
// A leading quote stops Excel from running a cell that starts with = + - or @ as a formula.
const safeCell = (value) => {
  const text = String(value ?? "");
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
};

const CURATION_LABELS = { [CONTENT_STATUS.APPROVED]: "Approved", [CONTENT_STATUS.UNDER_REVIEW]: "Submitted" };
const APPROVAL_LABELS = { [CONTENT_STATUS.APPROVED]: "Approved", [CONTENT_STATUS.UNDER_REVIEW]: "Pending approval", [CONTENT_STATUS.DRAFT]: "Not submitted" };

// A draft chapter has no status label of its own, so its label comes from the review comment and the assignee.
function curationStatus(chapter) {
  if (CURATION_LABELS[chapter.status]) return CURATION_LABELS[chapter.status];
  if (chapter.reviewComment?.text) return "Changes requested";
  return chapter.assignedTo ? "Assigned" : "Not assigned";
}

const approvalStatus = (chapter) => APPROVAL_LABELS[chapter.status];

/** @extends {BaseManager<ChapterDao>} */
class ChapterManager extends BaseManager {
  constructor() {
    super(new ChapterDao());
    this.masterSubejectDao = new MasterSubjectDao();
  }

  async scriptFromLp(req) {
    let lessonPlans = req.body;
    let chapterCount = 0;
    let subjectCount = 0;
    let indexPathCount = 0

    if (typeof lessonPlans === 'object' && !Array.isArray(lessonPlans)) {
      lessonPlans = [lessonPlans];
    }

    lessonPlans = lessonPlans.filter((lp) => lp.lp_level == "CHAPTER");

    for (let i = 0; i < lessonPlans.length; i++) {
      let subjectName = lessonPlans[i].chapter_id.match(subjectRegex)[1];
      let title = lessonPlans[i].chapter_id.match(titleRegex)[1];
      let medium = lessonPlans[i].chapter_id.match(mediumRegex)[1];
      let board = lessonPlans[i].chapter_id.match(boardRegex)[1];
      let standard = lessonPlans[i].chapter_id.match(standardRegex)[1];
      let orderNumber = lessonPlans[i].chapter_id.match(orderNumberRegex)[1];


      let subject = await this.masterSubejectDao.getByNameAndBoard(
        subjectName,
        board
      );


      if (!subject) {
        let subjectData = await this.masterSubejectDao.getOne({ subjectName })
        if (subjectData && !subjectData.boards.includes(board)) {
          subjectData.boards.push(board);
          subject = await subjectData.save();
        } else {
          subject = await this.masterSubjectDao.create({
            subjectName,
            boards: [board],
            sem: getSemester(subjectName),
            name: formatSubject(subjectName)
          });
        }
        subjectCount += 1;
      }

      let chapter = await this.dao.getOne({
        board,
        medium,
        topics: title,
        standard: Number(standard),
        orderNumber: Number(orderNumber),
      });

      if (chapter) {
        if (lessonPlans[i]?.index_path) {
          chapter.indexPath = lessonPlans[i]?.index_path
          await chapter.save();
          indexPathCount += 1
        }
        continue;
      }

      let chapterObj = {
        subjectId: subject._id,
        topics: title,
        subTopics: lessonPlans[i].subtopics,
        medium: medium,
        board: board,
        standard: Number(standard),
        orderNumber: Number(orderNumber),
        indexPath: lessonPlans[i]?.index_path
      };

      await this.dao.create(chapterObj);
      chapterCount += 1;

    }

    return {
      success: true,
      message: "Data Added!",
      data: {
        subjectSuccessCount: subjectCount,
        chapterSuccessCount: chapterCount,
        indexPathUpdateCount: indexPathCount
      },
    };
  }


  async updateChapter(req) {
    let chapters = req.body;
    let updateCounter = 0;
    const parsed = [];
    if (!Array.isArray(chapters)) throw new AppError("Send a list of chapters.", 400);

    for (let i = 0; i < chapters.length; i++) {
      const _id = chapters[i]?._id;
      const part = (regex) => (typeof _id === "string" ? _id.match(regex)?.[1] : undefined);
      const title = part(titleRegex);
      const medium = part(mediumRegex);
      const board = part(boardRegex);
      const standard = part(standardRegex);
      const orderNumber = part(orderNumberRegex);
      if ([title, medium, board, standard, orderNumber].some((v) => v === undefined)) {
        throw new AppError(`Chapter ${i + 1} has an invalid "_id". Use the format from the chapter JSON export (title, medium, board, standard and order number).`, 400);
      }

      const topics = chapters[i].topics ?? [];
      if (!Array.isArray(topics) || topics.some((t) => typeof t?.title !== "string")) {
        throw new AppError(`Chapter ${i + 1} has a topic without a "title". Add a text "title" to every topic.`, 400);
      }

      parsed.push({ title, medium, board, standard, orderNumber, topics });
    }

    for (let i = 0; i < parsed.length; i++) {
      const { title, medium, board, standard, orderNumber, topics } = parsed[i];
      let topicsLearningOutcomes = topics.map(item => {
        return {
          title: item.title.trim(),
          learningOutcomes: item.learning_outcomes
        };
      })

      let subtopics = topics.map(e => e.title.trim());

      let updatedChapter = await Chapter.findOneAndUpdate(
        {
          board,
          medium,
          topics: title,
          standard: Number(standard),
          orderNumber: Number(orderNumber),
        },
        {
          $set: {
            indexPath: chapters[i].index_path,
            learningOutcomes: chapters[i].learning_outcomes,
            topicsLearningOutcomes,
            subTopics: subtopics
          },
        },
        { new: true }
      );

      if (updatedChapter) {
        updateCounter += 1
      }

    }

    return {
      success: true,
      message: "Chapters updated with index path and LO's!",
      data: {
        chapterUpdateCount: updateCounter
      },
    };
  }

  async getBySemester(
    filters = {}
  ) {
    let data = await this.dao.getChapterBySemester(filters);
    return formatApiReponse(true, "", data);
  }

  // A missing or non-standard index path is a warning, not a failure, because the ingestion pipeline writes that field later.
  async bulkUpload(chapters, dryRun = false, userId) {
    try {
      if (!Array.isArray(chapters) || chapters.length === 0) {
        return formatApiReponse(
          false,
          "chapters must be a non-empty array.",
          {}
        );
      }

      // subjectId can be a master subject _id or its subjectName, resolved by board.
      const allSubjects = await MasterSubject.find({
        isDeleted: { $ne: true },
      }).lean();

      const subjectResolver = buildIdOrNameResolver(allSubjects, (subject) =>
        (subject.boards || []).map(
          (board) => `${String(board).toLowerCase()}|${String(subject.subjectName).toLowerCase()}`
        )
      );

      const resolveSubject = (chapter) =>
        subjectResolver.resolve(
          chapter?.subjectId,
          typeof chapter?.subjectId === "string"
            ? `${String(chapter?.board).toLowerCase()}|${chapter.subjectId.trim().toLowerCase()}`
            : null
        );

      const resolvedSubjects = chapters.map((chapter) => resolveSubject(chapter));

      const normalizedChapters = chapters.map((chapter, index) =>
        resolvedSubjects[index]
          ? { ...chapter, subjectId: String(resolvedSubjects[index]._id) }
          : chapter
      );

      const batchErrors = checkBatch(normalizedChapters);

      const subjectIds = [
        ...new Set(resolvedSubjects.filter(Boolean).map((subject) => String(subject._id))),
      ];

      const existing = await Chapter.find({ subjectId: { $in: subjectIds } })
        .select("topics medium standard board orderNumber subjectId isDeleted status indexPath")
        .lean();

      const liveIdentity = new Map();
      const liveOrder = new Map();
      const deletedIdentity = new Map();

      existing.forEach((chapter) => {
        const key = identityKey({ ...chapter, subjectId: String(chapter.subjectId) });
        const order = orderKey({ ...chapter, subjectId: String(chapter.subjectId) });

        if (this.isGenuinelyDeleted(chapter)) {
          deletedIdentity.set(key, chapter);
          return;
        }

        liveIdentity.set(key, chapter);
        if (!liveOrder.has(order)) liveOrder.set(order, chapter);
      });

      const rows = normalizedChapters.map((chapter, index) => {
        const subject = resolvedSubjects[index];

        if (!subject) {
          return {
            row: index + 1,
            topics: chapter?.topics ?? "",
            orderNumber: chapter?.orderNumber ?? null,
            errors: [
              `subjectId "${chapters[index]?.subjectId}" matches no master subject for board "${chapter?.board}". Give the subject's id, or its exact name from the subject list.`,
            ],
            warnings: [],
            indexPath: chapter?.indexPath || "",
          };
        }

        const { errors, warnings } = checkRow(chapter);
        errors.push(...batchErrors[index]);

        const row = {
          row: index + 1,
          topics: chapter?.topics ?? "",
          orderNumber: chapter?.orderNumber ?? null,
          errors,
          warnings,
          indexPath: chapter?.indexPath || "",
        };

        if (errors.length > 0) return row;

        if (
          Array.isArray(subject.boards) &&
          subject.boards.length > 0 &&
          !subject.boards.includes(chapter.board)
        ) {
          errors.push(
            `board "${chapter.board}" is not a board of the subject "${subject.name}". The subject boards are ${subject.boards.join(", ")}.`
          );
        }

        const applicable = (subject.applicableClasses || []).find(
          (entry) => entry.board === chapter.board
        );

        if (
          applicable &&
          Array.isArray(applicable.classes) &&
          !applicable.classes.includes(chapter.standard)
        ) {
          errors.push(
            `class ${chapter.standard} is not a class of the subject "${subject.name}" for the board ${chapter.board}. The subject classes are ${applicable.classes.join(", ")}.`
          );
        }

        const key = identityKey(chapter);
        const order = orderKey(chapter);

        if (liveIdentity.has(key)) {
          errors.push(
            `the chapter "${chapter.topics}" already exists with the id ${liveIdentity.get(key)._id}. Edit that chapter instead.`
          );
        }

        const orderTwin = liveOrder.get(order);
        if (orderTwin) {
          errors.push(
            `order number ${chapter.orderNumber} already belongs to the chapter "${orderTwin.topics}" (${orderTwin._id}) in the same subject, board, medium and class. Change the order number, or remove the duplicate.`
          );
        }

        if (deletedIdentity.has(key)) {
          warnings.push(
            `a deleted chapter with the same name exists (${deletedIdentity.get(key)._id}). Restore that chapter if you want its lesson plans back.`
          );
        }

        const expectedPath = buildIndexPath(chapter, subject.subjectName);

        if (!chapter.indexPath) {
          row.indexPath = expectedPath;
          warnings.push(
            `indexPath was empty, so the upload set it to "${expectedPath}". Content generation fails for this chapter until the ingestion pipeline indexes the textbook.`
          );
        } else if (chapter.indexPath !== expectedPath) {
          warnings.push(
            `indexPath is "${chapter.indexPath}" but the ingestion pipeline uses "${expectedPath}". Check the path before you generate content.`
          );
        }

        return row;
      });

      // Upload carries no learning outcomes; the content generation pipeline fills them in later.
      const documents = normalizedChapters.map((chapter, index) =>
        this.withDraftMetadata(
          {
            ...chapter,
            medium: String(chapter.medium).toLowerCase(),
            indexPath: rows[index].indexPath,
            topicsLearningOutcomes: (chapter.subTopics || []).map((subTopic) => ({
              title: subTopic,
              learningOutcomes: [],
            })),
          },
          userId
        )
      );

      return this.finalizeBulkUpload({
        Model: Chapter,
        rows,
        documents,
        dryRun,
        entityLabel: "chapters",
      });
    } catch (err) {
      console.error("bulkUpload failed:", err);
      return formatApiReponse(false, err?.message, null);
    }
  }

  async createMissingChapters(rows, dryRun, userId) {
    const subjects = await MasterSubject.find({ isDeleted: { $ne: true } }).lean();
    const out = [];
    const siblingsByScope = new Map();

    const subTopicsByChapter = new Map();
    for (const { chapterName, ...row } of rows) {
      const key = !row.chapterId && this._chapterKey(row, chapterName.trim());
      if (!key) continue;
      const own = row.isAll || !Array.isArray(row.subTopics) ? [] : row.subTopics;
      subTopicsByChapter.set(key, [...new Set([...(subTopicsByChapter.get(key) || []), ...own])]);
    }

    for (const { chapterName, ...row } of rows) {
      if (row.chapterId) {
        out.push(row);
        continue;
      }
      const topics = chapterName.trim();
      const key = this._chapterKey(row, topics);
      const found =
        dryRun || !key
          ? null
          : await this._findOrCreateChapter(row, topics, subjects, userId, siblingsByScope, subTopicsByChapter.get(key));
      out.push(
        found?.error
          ? { ...row, chapterId: topics, chapterProblem: found.error }
          : { ...row, chapterId: found ? String(found._id) : topics }
      );
    }

    return out;
  }

  // Admin approval of a draft plan or resource needs a live chapter, or the content goes live under a hidden chapter.
  async approvalBlockedByChapter(Model, id, entity) {
    const record = await Model.findById(id).lean();
    if (record?.status !== CONTENT_STATUS.DRAFT) return null;
    const chapter = await Chapter.findById(record.chapterId).lean();
    if (chapter && chapter.isDeleted !== true) return null;
    return formatApiReponse(
      false,
      `This ${entity} belongs to a chapter that is not approved yet. Approve the chapter first, then approve the ${entity}.`,
      null
    );
  }

  _chapterKey(row, topics) {
    if (typeof row.subject !== "string" || typeof row.medium !== "string" || !row.subject || !row.medium) return null;
    return [row.board, row.class, row.medium.toLowerCase(), row.subject.trim().toLowerCase(), topics.toLowerCase()].join("|");
  }

  async _findOrCreateChapter(row, topics, subjects, userId, siblingsByScope, subTopics) {
    const subject = subjects.find(
      (item) => item.boards.includes(row.board) && item.subjectName.toLowerCase() === row.subject.trim().toLowerCase()
    );
    if (!subject) return null;

    const medium = row.medium.toLowerCase();
    const scope = [subject._id, row.board, row.class, medium].join("|");
    if (!siblingsByScope.has(scope)) {
      const found = await Chapter.find({ subjectId: subject._id, board: row.board, standard: row.class }).lean();
      siblingsByScope.set(scope, found.filter((item) => String(item.medium).toLowerCase() === medium));
    }
    const siblings = siblingsByScope.get(scope);

    const twin = siblings.find((item) => item.topics.trim().toLowerCase() === topics.toLowerCase());
    if (twin) return twin.isDeleted !== true || twin.status === CONTENT_STATUS.DRAFT ? twin : null;

    const problems = [
      textProblem(topics) && `chapterName ${textProblem(topics)}`,
      ...subTopics.map((item, index) => textProblem(item) && `subTopics[${index}] ${textProblem(item)}`),
      ...duplicates(subTopics).map((item) => `subTopics repeats "${item}"`),
      !subTopics.length && "no subtopics are listed. Rows with isAll true cannot create a chapter",
    ].filter(Boolean);
    if (problems.length) {
      return { error: `The new chapter "${topics}" cannot be created: ${problems.join("; ")}. List its subtopics in subTopics, or give the id of an existing chapter.` };
    }

    const chapter = {
      subjectId: subject._id,
      topics,
      medium,
      standard: row.class,
      board: row.board,
      orderNumber: Math.max(0, ...siblings.map((item) => item.orderNumber || 0)) + 1,
      subTopics,
    };
    chapter.createKey = [subject._id, row.board, row.class, medium, topics.toLowerCase()].join("|");
    chapter.indexPath = buildIndexPath(chapter, subject.subjectName);
    chapter.topicsLearningOutcomes = chapter.subTopics.map((title) => ({ title, learningOutcomes: [] }));

    try {
      const created = await Chapter.create(this.withDraftMetadata(chapter, userId));
      siblings.push(created);
      return created;
    } catch (err) {
      if (err.code !== 11000) throw err;
      return Chapter.findOne({ createKey: chapter.createKey }).lean();
    }
  }

  // Existing chapters that could conflict with `chapter` on name or order number,
  // scoped to the same subject.
  async _liveSiblings(chapter) {
    return Chapter.find({
      _id: { $ne: chapter._id },
      subjectId: chapter.subjectId,
    })
      .select("topics medium standard board orderNumber subjectId isDeleted status")
      .lean();
  }

  _conflictKeyFns() {
    return [
      (r) => identityKey({ ...r, subjectId: String(r.subjectId) }),
      (r) => orderKey({ ...r, subjectId: String(r.subjectId) }),
    ];
  }

  _model() {
    return Chapter;
  }

  get _entityName() {
    return "chapter";
  }

  get _conflictHint() {
    return "Change the name or order number.";
  }

  _describe(chapter) {
    return `"${chapter.topics}"`;
  }

  _describeConflict(chapter) {
    return `the chapter "${chapter.topics}" (${chapter._id})`;
  }

  _approveTransition(chapter) {
    return this._moveChapter(
      { _id: chapter._id, status: CONTENT_STATUS.UNDER_REVIEW, isDeleted: true },
      { $set: { status: CONTENT_STATUS.APPROVED, isDeleted: false } }
    );
  }

  // One transaction: a failed child write must roll the chapter back too.
  _moveChapter(filter, update) {
    const set = { status: update.$set.status, isDeleted: update.$set.isDeleted ?? true };
    return mongoose.connection.transaction(async (session) => {
      const data = await Chapter.findOneAndUpdate(filter, update, { new: true, session });
      if (data) {
        for (const Model of [MasterLesson, MasterResource, Question]) {
          await Model.updateMany({ chapterId: filter._id, isDeleted: true, status: filter.status }, { $set: set }, { session });
        }
      }
      return data;
    });
  }

  async _draftOnlyError(id, action) {
    const chapter = await Chapter.findById(id).select("status isDeleted").lean();
    if (!chapter) return new AppError("Chapter not found. Reload the list and try again.", 404);
    if (chapter.status === CONTENT_STATUS.DRAFT) {
      return new AppError("The chapter changed before the update finished. Reload the list and try again.", 409);
    }
    return new AppError(`Chapter is ${stateWord(chapter)}. Only draft chapters can be ${action}.`, 409);
  }

  async assign(id, curatorId, adminId) {
    const isCurator = await User.exists({ _id: curatorId, isDeleted: { $ne: true }, "roles.role": CONTENT_CURATOR_ROLE_ID });
    if (!isCurator) throw new AppError("The selected user is not an active Content Curator. Choose a user from the Content Curator list.", 400);

    const now = new Date();
    const assignedTo = new mongoose.Types.ObjectId(curatorId);
    const entry = { assignedTo, assignedBy: adminId, assignedAt: now, unassignedAt: null };
    const data = await Chapter.findOneAndUpdate(
      draftOnly(id),
      [{ $set: { assignedTo, assignmentHistory: { $concatArrays: [closeOpenAssignment(now), [entry]] } } }],
      { new: true }
    );
    if (!data) throw await this._draftOnlyError(id, "assigned or unassigned");

    return formatApiReponse(true, "Chapter assigned successfully!", data);
  }

  async unassign(id) {
    const data = await Chapter.findOneAndUpdate(
      draftOnly(id),
      [{ $set: { assignedTo: null, assignmentHistory: closeOpenAssignment(new Date()) } }],
      { new: true }
    );
    if (!data) throw await this._draftOnlyError(id, "assigned or unassigned");

    return formatApiReponse(true, "Chapter unassigned successfully!", data);
  }

  async submit(id, curatorId) {
    const chapter = await Chapter.findById(id).select("subTopics").lean();
    if (!chapter) throw new AppError("Chapter not found. Reload the list and try again.", 404);

    const planned = await MasterLesson.distinct("subTopics", { chapterId: id, $nor: [{ isDeleted: true, status: CONTENT_STATUS.APPROVED }] });
    const covered = new Set(planned.map(normalize));
    const missing = chapter.subTopics.filter((subTopic) => !covered.has(normalize(subTopic)));
    if (missing.length) {
      throw new AppError(`Cannot submit yet. These subtopics have no lesson plan: ${missing.join(", ")}. Add a lesson plan for each, then submit again.`, 409);
    }

    const data = await this._moveChapter(
      { ...draftOnly(id), assignedTo: curatorId },
      { $set: { status: CONTENT_STATUS.UNDER_REVIEW, submittedAt: new Date() }, $unset: { reviewComment: 1 } }
    );
    if (!data) throw await this._draftOnlyError(id, "submitted");

    return formatApiReponse(true, "Chapter submitted for review.", data);
  }

  async requestChanges(id, comment, adminId) {
    const data = await this._moveChapter(
      { _id: id, isDeleted: true, status: CONTENT_STATUS.UNDER_REVIEW },
      { $set: { status: CONTENT_STATUS.DRAFT, reviewComment: { text: comment.trim(), by: adminId, at: new Date() } } }
    );
    if (!data) throw new AppError("Chapter is not under review. Only chapters under review can be sent back for changes. Reload the list and try again.", 409);

    return formatApiReponse(true, "Chapter sent back for changes.", data);
  }

  async curators() {
    const users = await User.find({ "roles.role": CONTENT_CURATOR_ROLE_ID, isDeleted: { $ne: true } })
      .select("identity.name")
      .sort({ "identity.name": 1 })
      .lean();
    return formatApiReponse(true, "", { results: users.map((user) => ({ _id: user._id, name: user.identity.name })) });
  }

  async exportCsv(filters, sort, status) {
    const chapters = await this.dao.getAllForExport(EXPORT_LIMIT + 1, filters, sort, status);
    if (chapters.length > EXPORT_LIMIT) {
      throw new AppError(`The export holds at most ${EXPORT_LIMIT} chapters, and more chapters match. Narrow the filters (Assigned, Curator, Board, Class, Medium, Subject) or the Records tab, then export again.`, 409);
    }

    const curators = await User.find({ _id: { $in: chapters.map((chapter) => chapter.assignedTo).filter(Boolean) } })
      .select("identity.name")
      .lean();
    const curatorName = new Map(curators.map((curator) => [String(curator._id), curator.identity.name]));

    const rows = chapters.map((chapter) => [
      chapter.board,
      chapter.standard,
      chapter.medium,
      chapter.subjectName,
      chapter.topics,
      curatorName.get(String(chapter.assignedTo)),
      curationStatus(chapter),
      timestamp(chapter.submittedAt),
      approvalStatus(chapter),
      timestamp(chapter.updatedAt),
    ]);

    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Chapters").addRows([CSV_COLUMNS, ...rows].map((row) => row.map(safeCell)));
    return workbook.csv.writeBuffer({ formatterOptions: { rowDelimiter: "\r\n", quoteColumns: true } });
  }
}

module.exports = ChapterManager;
