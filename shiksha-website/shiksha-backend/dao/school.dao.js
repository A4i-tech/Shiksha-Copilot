const School = require("../models/school.model.js");
const BaseDao = require("./base.dao.js");

class SchoolDao extends BaseDao {
	constructor() {
		super(School);
	}

	getCursor(filters, sort) {
		return School.find(filters).sort(sort).lean().cursor({ batchSize: 100 });
	}

	// Name and place of each school, keyed by id. Used for the header of the leaders dashboard.
	async getPlacesByIds(ids) {
		const schools = await School.find({ _id: { $in: ids } }).select("name state district block").lean();
		return Object.fromEntries(schools.map((school) => [String(school._id), school]));
	}

	async getBySchoolId(data) {
		let result = await School.findOne({
			schoolId: data,
		});
		return result;
	}

	async update(id, updates, session = null) {
		const result = await School.findOneAndUpdate(
			{
				_id: id,
				isDeleted: false,
			},
			{
				$set: updates,
			},
			{ new: true, useFindAndModify: false, session: session }
		);
		return result;
	}
}

module.exports = SchoolDao;
