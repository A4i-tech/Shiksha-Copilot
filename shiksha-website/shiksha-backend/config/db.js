// db.js
require("dotenv").config();
const mongoose = require("mongoose");
const MONGO_URL = process.env.MONGO_URL;
const runMigrations = require("../migrations/migration");
const QuestionBankCache = require("../models/question.bank.cache.model");
const QuestionBankConfiguration = require("../models/question.bank.config.model");
const AuditLog = require("../models/audit.log.model");
const ProactiveSchoolConfig = require("../models/proactive.school.config.model");
const StaffAbsence = require("../models/staff.absence.model");
const CoverAssignment = require("../models/cover.assignment.model");
const ProactiveCard = require("../models/proactive.card.model");
const ProactiveContextEvent = require("../models/proactive.context.event.model");
const ProactiveNotification = require("../models/proactive.notification.model");
const ProactivePrefs = require("../models/proactive.prefs.model");

class DBService {
	constructor() {
		this.connection = null;
		this.isOnConnectExecuted = false;
	}

	async connect() {
		try {
			mongoose.Promise = global.Promise;
			await mongoose.connect(MONGO_URL);
			this.connection = mongoose.connection;
			await AuditLog.updateMany({ status: "in_progress" }, { $set: { status: "failure", logUrl: null } });
			await this.onConnect();
			return { connected: true, message: "Connected To Database" };
		} catch (err) {
			console.error("Error -> DB connection failed!", err);
			throw err;
		}
	}

	async onConnect() {
		try {
			await Promise.all([
				QuestionBankCache.createIndexes(),
				QuestionBankConfiguration.createIndexes(),
				ProactiveSchoolConfig.createIndexes(),
				StaffAbsence.createIndexes(),
				CoverAssignment.createIndexes(),
				ProactiveCard.createIndexes(),
				ProactiveContextEvent.createIndexes(),
				ProactiveNotification.createIndexes(),
				ProactivePrefs.createIndexes(),
			]);
			const ttlIndex = {
				name: "question_bank_cache_updated_at_ttl",
				expireAfterSeconds: Number(process.env.QUESTION_BANK_CACHE_TTL_SECONDS) || 60 * 60 * 24 * 7,
			};
			try {
				await QuestionBankCache.collection.createIndex({ updatedAt: 1 }, ttlIndex);
			} catch (err) {
				if (err.code !== 85) throw err;
				await this.connection.db.command({
					collMod: QuestionBankCache.collection.collectionName,
					index: ttlIndex,
				});
			}
			await runMigrations();
			if (!this.isOnConnectExecuted) {
				this.isOnConnectExecuted = true;
				console.log("onConnect executed successfully.");
			}
		} catch (err) {
			console.log("Error -> DBService -> onConnect -> err", err);
			throw err;
		}
	}

	async init() {
		try {
			if (!this.connection) await this.connect();
			await this.onConnect();
			console.log("DBService initialized successfully.");
		} catch (err) {
			console.log("Error -> DBService -> init -> err", err);
			throw err;
		}
	}

	async getConnection() {
		try {
			await this.init();
			return this.connection;
		} catch (err) {
			console.log("Error -> DBService -> getConnection -> err", err);
		}
	}

	closeConnection() {
		try {
			if (this.connection) {
				this.connection.close();
				console.log("DB connection closed");
			}
		} catch (err) {
			console.log("Error -> DBService -> closeConnection -> ", err);
		}
	}

}

const dbService = new DBService();

module.exports = dbService;
