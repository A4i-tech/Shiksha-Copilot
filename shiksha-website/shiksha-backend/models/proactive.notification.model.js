const mongoose = require("mongoose");
const { Schema } = mongoose;

const deliverySchema = new Schema(
  {
    channel: { type: String },
    at: { type: Date },
    ok: { type: Boolean },
  },
  { _id: false }
);

const proactiveNotificationSchema = new Schema(
  {
    schoolId: { type: Schema.Types.ObjectId, required: true },
    teacherId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: ["cover", "cover-update", "no-cover"], required: true },
    title: { type: String },
    body: { type: String },
    whyText: { type: String },
    coverId: { type: Schema.Types.ObjectId },
    dedupeKey: { type: String, required: true },
    channels: { type: [String], default: ["in_app"] },
    deliveries: { type: [deliverySchema], default: [] },
    readAt: { type: Date },
    expireAt: { type: Date, expires: 0 },
  },
  { timestamps: true }
);

proactiveNotificationSchema.index({ dedupeKey: 1 }, { unique: true });
proactiveNotificationSchema.index({ teacherId: 1, createdAt: -1 });

const ProactiveNotification = mongoose.model("ProactiveNotification", proactiveNotificationSchema);

module.exports = ProactiveNotification;
