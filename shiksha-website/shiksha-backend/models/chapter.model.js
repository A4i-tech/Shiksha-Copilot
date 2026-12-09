'use strict';
const mongoose = require('mongoose');
const { CONTENT_STATUS, CONTENT_STATUSES } = require('../constants/content-status');

const ChapterSchema = new mongoose.Schema(
  {
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MasterSubject',
      required: true,
      index: true
    },
    topics: { type: String, required: true },
    subTopics: { type: [String], default: [] },
    medium: { type: String, index: true },
    standard: { type: Number, index: true },
    board: { type: String, index: true },
    orderNumber: { type: Number, index: true },
    isDeleted: { type: Boolean, default: false },
    status: { type: String, enum: CONTENT_STATUSES, default: CONTENT_STATUS.APPROVED },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    assignmentHistory: [
      {
        _id: false,
        assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        assignedAt: { type: Date },
        unassignedAt: { type: Date, default: null }
      }
    ],
    submittedAt: { type: Date },
    reviewComment: {
      text: { type: String },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      at: { type: Date }
    },

    learningOutcomes: { type: [String], default: [] },

    topicsLearningOutcomes: [
      {
        title: { type: String },
        learningOutcomes: { type: [String], default: [] }
      }
    ],

    createKey: { type: String },

    indexPath: { type: String },

    isGrammar: { type: Boolean, default: false },
    grammarTopics: { type: [String], default: [] },
    grammarSourceChapters: { type: [String], default: [] }
  },
  { timestamps: true }
);

ChapterSchema.index({ standard: 1, medium: 1, board: 1, subjectId: 1 });
ChapterSchema.index({ isDeleted: 1, status: 1, createdBy: 1 });
ChapterSchema.index({ assignedTo: 1, isDeleted: 1, status: 1 });
// Set only on chapters an admin upload creates. Two concurrent uploads of one name cannot both insert.
ChapterSchema.index({ createKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Chapters', ChapterSchema, 'chapters');