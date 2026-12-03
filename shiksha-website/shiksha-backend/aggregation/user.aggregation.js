const User = require("../models/user.model");
const mongoose = require("mongoose");
const ObjectId = mongoose.Types.ObjectId;
class UserAggregation {
  getUserList(page, limit, processedFilters, sort) {
    return this._getUsers(page, limit, processedFilters, sort, false);
  }

  getUserCursor(processedFilters, sort) {
    return this._getUsers(undefined, undefined, processedFilters, sort, true);
  }

  async _getUsers(page, limit, processedFilters, sort, cursor) {
    try {
      // Extract trainingStatus filter and remove it from processedFilters
      const { trainingStatus, ...otherFilters } = processedFilters;
      const trainingStages = [
        {
          $lookup: {
            from: "teachertrainingbatches",
            let: { userId: "$_id" },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ["$isSubmitted", true] },
                      { $in: ["$$userId", "$attendance"] }
                    ]
                  }
                }
              },
              { $limit: 1 }
            ],
            as: "trainingAttendance"
          }
        },
        {
          $addFields: {
            trainingStatus: {
              $cond: {
                if: { $gt: [{ $size: "$trainingAttendance" }, 0] },
                then: "trained",
                else: "untrained"
              }
            }
          }
        }
      ];
      const remainingTrainingStages = trainingStatus ? [] : trainingStages;
      const paginationStages = [
        { $sort: Object.keys(sort).length > 0 ? sort : { _id: 1 } },
        ...(limit > 0 ? [{ $skip: (page - 1) * limit }, { $limit: limit }] : []),
      ];
      const projectStage = {
        $project: {
          identity: 1,
          roles: {
            $map: {
              input: "$roles",
              as: "assignment",
              in: {
                _id: "$$assignment._id",
                dep: "$$assignment.dep",
                role: {
                  $arrayElemAt: [
                    { $filter: { input: "$roleDefinitions", as: "role", cond: { $eq: ["$$role._id", "$$assignment.role"] } } },
                    0,
                  ],
                },
              },
            },
          },
          profiles: 1,
          school: 1,
          profileImage: 1,
          profileImageExpiresIn: 1,
          isDeleted: 1,
          isLoginAllowed: 1,
          createdAt: 1,
          updatedAt: 1,
          trainingStatus: 1,
        },
      };
      const pipeline = [
        {
          $lookup: {
            from: "schools",
            localField: "roles.dep",
            foreignField: "_id",
            as: "schools",
          },
        },
        { $set: { school: { $arrayElemAt: ["$schools", 0] } } },
        {
          $lookup: {
            from: "roles",
            localField: "roles.role",
            foreignField: "_id",
            as: "roleDefinitions",
          },
        },
        { $match: otherFilters },
        ...(trainingStatus ? [...trainingStages, { $match: { trainingStatus } }] : []),
      ];

      if (!limit) {
        pipeline.push(...remainingTrainingStages, projectStage, ...paginationStages);
      } else if (sort.trainingStatus) {
        pipeline.push(...remainingTrainingStages, projectStage, {
          $facet: { data: paginationStages, totalCount: [{ $count: "count" }] }
        });
      } else {
        pipeline.push({
          $facet: {
            data: [...paginationStages, ...remainingTrainingStages, projectStage],
            totalCount: [{ $count: "count" }],
          }
        });
      }

      if (cursor) return User.aggregate(pipeline).cursor({ batchSize: 100 });

      const users = await User.aggregate(pipeline);
      return limit ? users : [{ data: users, totalCount: [{ count: users.length }] }];
    } catch (err) {
      console.log("Error --> UserAggregation, getUserList", err);
      throw err;
    }
  }

  async getClasswithGroupedSubjects(id) {
    try {
      let pipeline = [
        {
          $match: {
            _id: new ObjectId(id),
          },
        },
        {
          $unwind: {
            path: "$profiles.teacher.classes"
          },
        },
        {
          $group: {
            _id: {
              name: "$profiles.teacher.classes.name",
              board: "$profiles.teacher.classes.board",
              class: "$profiles.teacher.classes.class",
              medium: "$profiles.teacher.classes.medium",
              section: { $ifNull: ["$profiles.teacher.classes.section", "A"] },
            },
            room: { $first: "$profiles.teacher.classes.room" },
            subjects: {
              $push: {
                subjectName: "$profiles.teacher.classes.subject",
                sem: "$profiles.teacher.classes.sem",
              },
            },
            boysStrength: { $first: "$profiles.teacher.classes.boysStrength" },
            girlsStrength: { $first: "$profiles.teacher.classes.girlsStrength" },
          },
        },
        {
          $project: {
            name: "$_id.name",
            board: "$_id.board",
            class: "$_id.class",
            medium: "$_id.medium",
            section: "$_id.section",
            room: 1,
            subjects: 1,
            boysStrength: 1,
            girlsStrength: 1,
            _id: 0,
          },
        },
      ];
      let groupedClasseswithSubjects = await User.aggregate(pipeline);
      return groupedClasseswithSubjects;
    } catch (err) {
      console.log("Error --> UserAggregation, getGroupedSubjects", err);
      throw err;
    }
  }
}

const userAggregation = new UserAggregation();

module.exports = userAggregation;
