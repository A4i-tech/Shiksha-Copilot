const express = require("express");
const asyncMiddleware = require("../middlewares/asyncMiddleware");
const { isAuthenticated } = require("../middlewares/auth");
const userAggregation = require("../aggregation/user.aggregation");
const { schoolDependency } = require("../helper/permission.helper");
const { sectionId } = require("../helper/section.helper");
const SchoolClass = require("../models/school.class.model");

const router = express.Router();

const toStrength = (boys, girls) => ({
	boys: boys ?? null,
	girls: girls ?? null,
	total: typeof boys === "number" && typeof girls === "number" ? boys + girls : null,
});

router.get("/teacher/class-profile", isAuthenticated, asyncMiddleware(async (req, res) => {
	const { _id: teacherId, roles, profiles } = req.user;
	if (!profiles.teacher) {
		return res.json({ success: true, message: "No teacher profile found", data: { teacherId: null, schoolId: null, classes: [] } });
	}

	const schoolId = schoolDependency(roles);
	const sections = await userAggregation.getClasswithGroupedSubjects(teacherId);
	const schoolClasses = await SchoolClass.find({ schoolId }).lean();
	const standardOf = (s) => schoolClasses.find((c) => c.board === s.board && c.medium === s.medium)?.classDetails?.find((d) => d.standard === s.class && (d.section || "A") === s.section);
	const classes = sections.map((section) => ({
		sectionId: sectionId(schoolId, section.board, section.medium, section.class, section.section, section.name),
		board: section.board,
		medium: section.medium,
		class: section.class,
		section: section.section,
		subject: section.name,
		subjects: section.subjects.map((s) => ({ key: s.subjectName, sem: s.sem })),
		strength: toStrength(section.boysStrength ?? standardOf(section)?.boysStrength, section.girlsStrength ?? standardOf(section)?.girlsStrength),
		abilitySpread: null,
		room: section.room ? { projector: section.room.projector, ifpPanel: section.room.ifpPanel, power: section.room.power } : null,
		facilities: profiles.teacher.facilities,
	}));

	res.json({ success: true, message: "Class profile retrieved successfully", data: { teacherId, schoolId, classes } });
}));

module.exports = router;
