const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const ObjectId = mongoose.Types.ObjectId;

const auditLogSchema = new Schema(
  {
    eventType: {
      type: String,
      enum: ["Schools Import", "Schools Export", "Teachers Import", "Teachers Export", "Teachers Role Change", "Teachers Delete", "Teachers Edit", "Content Activity Export", "Dashboard Token", "Dashboard Board Save"],
      required: true,
    },
    status: {
        type: String,
        enum: ["in_progress", "success", "failure"],
        required: true,
    },
    logUrl: {
      type: String
    },
    metadata: {
      processedRows: Number,
      fileSizeBytes: Number,
      roleIds: [ObjectId],
      affectedIds: [ObjectId],
    },
    userId:{
      type: ObjectId,
			ref: "User",
			required: true,
    },
    name: {
      type: String,
      required: true,
    },
  },
  {
    timestamps: true, 
  }
);

const AuditLog = mongoose.model("AuditLog", auditLogSchema);

module.exports = AuditLog;
