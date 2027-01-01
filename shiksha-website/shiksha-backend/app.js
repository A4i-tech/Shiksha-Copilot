const { webcrypto } = require("crypto");
if (!globalThis.crypto) {
	globalThis.crypto = webcrypto;
}

const dotenv = require("dotenv");
dotenv.config();

const appInsights = require("applicationinsights");
const { requestContext, identitySpanProcessor, identityLogRecordProcessor, shareTokenRedactionProcessor } = require("./config/telemetry.identity");
appInsights
	.setup()
	.setAzureMonitorOptions({ spanProcessors: [shareTokenRedactionProcessor, identitySpanProcessor], logRecordProcessors: [identityLogRecordProcessor] })
	.start();
appInsights.defaultClient.context.tags[appInsights.defaultClient.context.keys.cloudRole] = "shiksha-backend";

const express = require("express");
const cors = require("cors");
const logger = require("morgan");
const dbService = require("./config/db");
const userRoutes = require("./routes/user.routes.js");
const masterLessonRoutes = require("./routes/master.lesson.routes");
const boardRoutes = require("./routes/board.routes");
const schoolRoutes = require("./routes/school.routes");
const schoolClassRoutes = require("./routes/school.class.routes");
const regionRoutes = require("./routes/region.routes");
const authRoutes = require("./routes/auth.routes");
const journeyRoutes = require("./routes/journey.routes");
const savedItemRoutes = require("./routes/saved.item.routes");
const shareRoutes = require("./routes/share.routes");
const publicShareRoutes = require("./routes/public.share.routes");
const contentActivityRoutes = require("./routes/content.activity.routes");
const roleRoutes = require("./routes/role.routes");
const presentationRoutes = require("./routes/presentation.routes");
const resourceRoutes = require("./routes/facility.routes");
const scheduleRoutes = require("./routes/schedule.routes");
const timetableRoutes = require("./routes/timetable.routes");
const masterSubjectRoutes = require("./routes/master.subject.routes");
const masterClassRoutes = require("./routes/master.class.routes");
const masterResourceRoutes = require("./routes/master.resource.routes");
const chapterRoutes = require("./routes/chapter.routes");
const teacherLessonRoutes = require("./routes/teacher.lesson.plan.routes");
const lessonFeedbackRoutes = require("./routes/feedback.lesson.routes");
const resourceFeedbackRoutes = require("./routes/teacher.feedback.routes");
const questionBankRoutes = require("./routes/question.bank.routes.js");
const lessonPlanTemplateRoutes = require("./routes/lesson.plan.template.routes.js");
const chatRoutes = require("./routes/chat.routes");
const auditRoutes = require("./routes/audit.log.route");
const errorMiddleware = require('./middlewares/error.middleware');
const conditionalMorganMiddleware = require('./config/morgan');
const teacherTrainingBatchRoutes = require('./routes/teacher.training.batch.routes.js');
const teacherAbsentRoutes = require('./routes/teacher.absent.routes.js');
const baselineSurveyRoutes = require('./routes/baselineSurvey.routes');
const endlineSurveyRoutes = require('./routes/endlineSurvey.routes');
const systemRoutes = require('./routes/system.routes.js');
const healthRoutes = require('./routes/health.routes.js');
const adminContentRoutes = require('./routes/admin.content.routes.js');
const curatorContentRoutes = require('./routes/curator.content.routes.js');
const analyticsRoutes = require('./routes/analytics.routes.js');
const classProfileRoutes = require('./routes/class.profile.routes.js');
const proactiveSystemAuthRoutes = require('./routes/proactive.system.auth.routes.js');
const proactiveRoutes = require('./routes/proactive.routes.js');
const proactiveSystemRoutes = require('./routes/proactive.system.routes.js');

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // trust Azure ingress/LB for HTTPS detection
app.use(requestContext);

const allowedOrigins = process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(",") : [/^http:\/\/localhost:\d+$/];
app.use(cors({ origin: allowedOrigins, optionsSuccessStatus: 200 }));
// after cors, so body-parser errors such as 413 keep their CORS headers
// rawBody feeds webhook HMAC verification
app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));

// a share link token is a capability: it is never written to the request log
app.use(logger("dev", { skip: (req) => req.originalUrl.startsWith("/api/public/") }));
app.use(conditionalMorganMiddleware);

const PORT = process.env.PORT;
dbService.connect().then((data) => {
	console.log(data.message);
	// saved work: hard-delete what is past its undo window or retention. Idempotent; a failure on one item does not stop the rest.
	const purge = () => require("./managers/saved.item.manager").purge().catch((e) => console.error("saved work purge failed", e.message));
	setInterval(purge, 60 * 60 * 1000).unref();
});

app.use("/", systemRoutes);
app.use("/", healthRoutes);
app.use("/api", healthRoutes);
app.use("/api", userRoutes);
app.use("/api", masterLessonRoutes);
app.use("/api", boardRoutes);
app.use("/api", schoolRoutes);
app.use("/api", schoolClassRoutes);
app.use("/api", regionRoutes);
app.use("/api", authRoutes);
app.use("/api", journeyRoutes);
app.use("/api", savedItemRoutes);
app.use("/api", shareRoutes);
app.use("/api", publicShareRoutes);
app.use("/api", contentActivityRoutes);
app.use("/api", roleRoutes);
app.use("/api", resourceRoutes);
app.use("/api", scheduleRoutes);
app.use("/api", timetableRoutes);
app.use("/api", proactiveSystemAuthRoutes);
app.use("/api", proactiveRoutes);
app.use("/api", proactiveSystemRoutes);
app.use("/api", masterSubjectRoutes);
app.use("/api", masterClassRoutes);
app.use("/api", masterResourceRoutes);
app.use("/api", presentationRoutes);
app.use("/api", chapterRoutes);
app.use("/api", teacherLessonRoutes);
app.use("/api", lessonFeedbackRoutes);
app.use("/api", resourceFeedbackRoutes);
app.use("/api", chatRoutes);
app.use("/api", auditRoutes);
app.use("/api", questionBankRoutes)
app.use("/api", lessonPlanTemplateRoutes)
app.use("/api", teacherTrainingBatchRoutes);
app.use('/api', teacherAbsentRoutes);
app.use('/api', baselineSurveyRoutes);
app.use('/api', endlineSurveyRoutes);
app.use('/api', adminContentRoutes);
app.use('/api', curatorContentRoutes);
app.use('/api', analyticsRoutes);
app.use('/api', classProfileRoutes);
if (process.env.SHIKSHA_DEVTOOLS === "true") app.use("/api/devtools", require("./routes/devtools.routes"));

app.use(errorMiddleware);

process.on('unhandledRejection', (reason, promise) => {
	const client = require("applicationinsights").defaultClient;
	if (client) {
		client.trackException({ exception: reason });
		client.flush({ callback: () => process.exit(1) });
	} else {
		process.exit(1);
	}
})
app.listen(PORT, () => console.log(`App listening on port ${PORT}!`));
