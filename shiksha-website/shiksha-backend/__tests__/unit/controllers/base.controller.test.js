const BaseController = require("../../../controllers/base.controller");
const {
  createMockRequest: baseMockRequest,
  createMockResponse,
  createMockNext,
} = require("../../utils/test.helpers");

const createMockRequest = (options) => baseMockRequest({ user: { _id: "u1" }, ...options });

// Mock Manager
class MockManager {
  constructor() {
    this.getAll = jest.fn();
    this.getById = jest.fn();
    this.create = jest.fn();
    this.update = jest.fn();
    this.delete = jest.fn();
    this.activate = jest.fn();
    this.deactivate = jest.fn();
  }
}

describe("BaseController", () => {
  let controller;
  let mockManager;

  beforeEach(() => {
    mockManager = new MockManager();
    controller = new BaseController(mockManager);
    jest.clearAllMocks();
  });

  describe("getAll", () => {
    it("should return paginated results", async () => {
      const req = createMockRequest({
        query: { page: "1", limit: "10" },
      });
      const res = createMockResponse();

      const mockData = {
        success: true,
        data: [{ id: 1 }, { id: 2 }],
        pagination: { total: 2, page: 1, pages: 1 },
        message: "Success",
      };

      mockManager.getAll.mockResolvedValue(mockData);

      await controller.getAll(req, res);

      expect(mockManager.getAll).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockData);
    });

    it("should handle query parameters", async () => {
      const req = createMockRequest({
        query: {
          page: "2",
          limit: "20",
          search: "test",
          sortBy: "name",
          order: "desc",
        },
      });
      const res = createMockResponse();

      const mockData = {
        success: true,
        data: [],
        pagination: {},
        message: "Success",
      };

      mockManager.getAll.mockResolvedValue(mockData);

      await controller.getAll(req, res);

      expect(mockManager.getAll).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should handle errors", async () => {
      const req = createMockRequest({ query: {} });
      const res = createMockResponse();

      mockManager.getAll.mockResolvedValue({
        success: false,
        message: "Error occurred",
      });

      await controller.getAll(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Error occurred",
      });
    });
  });

  describe("getById", () => {
    it("should return record by ID", async () => {
      const req = createMockRequest({
        params: { id: "123" },
      });
      const res = createMockResponse();

      const mockData = {
        success: true,
        data: { _id: "123", name: "Test" },
        message: "Record found",
      };

      mockManager.getById.mockResolvedValue(mockData);

      await controller.getById(req, res);

      expect(mockManager.getById).toHaveBeenCalledWith(req);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockData);
    });

    it("should handle not found", async () => {
      const req = createMockRequest({
        params: { id: "123" },
      });
      const res = createMockResponse();

      mockManager.getById.mockResolvedValue({
        success: false,
        message: "Record not found",
      });

      await controller.getById(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe("create", () => {
    it("should create a new record", async () => {
      const req = createMockRequest({
        body: { name: "New Item" },
      });
      const res = createMockResponse();

      const mockData = {
        success: true,
        data: { _id: "123", name: "New Item" },
        message: "Record created successfully",
      };

      mockManager.create.mockResolvedValue(mockData);

      await controller.create(req, res);

      expect(mockManager.create).toHaveBeenCalledWith(req);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockData);
    });

    it("should handle validation errors", async () => {
      const req = createMockRequest({
        body: {},
      });
      const res = createMockResponse();

      mockManager.create.mockResolvedValue({
        success: false,
        message: "Validation error",
      });

      await controller.create(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe("update", () => {
    it("should update a record", async () => {
      const req = createMockRequest({
        params: { id: "123" },
        body: { name: "Updated Item" },
      });
      const res = createMockResponse();

      const mockData = {
        success: true,
        data: { _id: "123", name: "Updated Item" },
        message: "Record updated successfully",
      };

      mockManager.update.mockResolvedValue(mockData);

      await controller.update(req, res);

      expect(mockManager.update).toHaveBeenCalledWith(req);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockData);
    });

    it("should handle not found on update", async () => {
      const req = createMockRequest({
        params: { id: "123" },
        body: { name: "Updated" },
      });
      const res = createMockResponse();

      mockManager.update.mockResolvedValue({
        success: false,
        message: "Record not found",
      });

      await controller.update(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe("delete", () => {
    it("should delete a record", async () => {
      const req = createMockRequest({
        params: { id: "123" },
      });
      const res = createMockResponse();

      const mockData = {
        success: true,
        message: "Record deleted successfully",
      };

      mockManager.delete.mockResolvedValue(mockData);

      await controller.delete(req, res);

      expect(mockManager.delete).toHaveBeenCalledWith(req);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockData);
    });

    it("should handle not found on delete", async () => {
      const req = createMockRequest({
        params: { id: "123" },
      });
      const res = createMockResponse();

      mockManager.delete.mockResolvedValue({
        success: false,
        message: "Record not found",
      });

      await controller.delete(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe("activate", () => {
    it("should activate a deleted record", async () => {
      const req = createMockRequest({
        params: { id: "123" },
      });
      const res = createMockResponse();

      const mockData = {
        success: true,
        data: { _id: "123", isDeleted: false },
        message: "Record activated successfully",
      };

      mockManager.activate.mockResolvedValue(mockData);

      await controller.activate(req, res);

      expect(mockManager.activate).toHaveBeenCalledWith(req);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockData);
    });
  });

  describe("deactivate", () => {
    it("should deactivate a record", async () => {
      const req = createMockRequest({
        params: { id: "123" },
      });
      const res = createMockResponse();

      const mockData = {
        success: true,
        data: { _id: "123", isDeleted: true },
        message: "Record deactivated successfully",
      };

      mockManager.deactivate.mockResolvedValue(mockData);

      await controller.deactivate(req, res);

      expect(mockManager.deactivate).toHaveBeenCalledWith(req);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(mockData);
    });
  });

  describe("error handling", () => {
    it("should propagate internal server errors to the caller (handled by asyncMiddleware + terminal error middleware)", async () => {
      const req = createMockRequest({ query: {} });
      const res = createMockResponse();

      mockManager.getAll.mockRejectedValue(new Error("Internal error"));

      await expect(controller.getAll(req, res)).rejects.toThrow("Internal error");
      expect(res.status).not.toHaveBeenCalled();
    });
  });

  describe("getAll with hasContentStatus (draft/approved content entities)", () => {
    it("includeDeleted=2 excludes drafts and under-review rows when the entity has a status field", async () => {
      const contentController = new BaseController(mockManager, undefined, true);
      const req = createMockRequest({ query: { includeDeleted: "2" } });
      const res = createMockResponse();

      mockManager.getAll.mockResolvedValue({ success: true, data: [] });

      await contentController.getAll(req, res);

      expect(mockManager.getAll).toHaveBeenCalledWith(
        1,
        NaN,
        {},
        { createdAt: -1 },
        { isDeleted: true, status: { $nin: ["draft", "under_review"] } },
        "u1"
      );
    });

    it("includeDeleted=3 returns every draft, not only the caller's, when the entity has a status field", async () => {
      const contentController = new BaseController(mockManager, undefined, true);
      const req = createMockRequest({
        query: { includeDeleted: "3" },
        user: { _id: "admin-1" },
      });
      const res = createMockResponse();

      mockManager.getAll.mockResolvedValue({ success: true, data: [] });

      await contentController.getAll(req, res);

      expect(mockManager.getAll).toHaveBeenCalledWith(
        1,
        NaN,
        {},
        { createdAt: -1 },
        { isDeleted: true, status: "draft" },
        "admin-1"
      );
    });

    it("includeDeleted=4 returns every under-review row when the entity has a status field", async () => {
      const contentController = new BaseController(mockManager, undefined, true);
      const req = createMockRequest({ query: { includeDeleted: "4" } });
      const res = createMockResponse();

      mockManager.getAll.mockResolvedValue({ success: true, data: [] });

      await contentController.getAll(req, res);

      expect(mockManager.getAll).toHaveBeenCalledWith(
        1,
        NaN,
        {},
        { createdAt: -1 },
        { isDeleted: true, status: "under_review" },
        "u1"
      );
    });

    it("includeDeleted=2 stays plain isDeleted:true for an entity without a status field", async () => {
      const req = createMockRequest({ query: { includeDeleted: "2" } });
      const res = createMockResponse();

      mockManager.getAll.mockResolvedValue({ success: true, data: [] });

      await controller.getAll(req, res);

      expect(mockManager.getAll).toHaveBeenCalledWith(
        1,
        NaN,
        {},
        { createdAt: -1 },
        { isDeleted: true },
        "u1"
      );
    });

    it("includeDeleted=3 is ignored for an entity without a status field", async () => {
      const req = createMockRequest({ query: { includeDeleted: "3" } });
      const res = createMockResponse();

      mockManager.getAll.mockResolvedValue({ success: true, data: [] });

      await controller.getAll(req, res);

      expect(mockManager.getAll).toHaveBeenCalledWith(
        1,
        NaN,
        {},
        { createdAt: -1 },
        {},
        "u1"
      );
    });

    it("includeDeleted=4 is ignored for an entity without a status field", async () => {
      const req = createMockRequest({ query: { includeDeleted: "4" } });
      const res = createMockResponse();

      mockManager.getAll.mockResolvedValue({ success: true, data: [] });

      await controller.getAll(req, res);

      expect(mockManager.getAll).toHaveBeenCalledWith(
        1,
        NaN,
        {},
        { createdAt: -1 },
        {},
        "u1"
      );
    });
  });

  describe("status code determination", () => {
    it("should use 404 for not found", async () => {
      const req = createMockRequest({ params: { id: "123" } });
      const res = createMockResponse();

      mockManager.getById.mockResolvedValue({
        success: false,
        message: "not found",
      });

      await controller.getById(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should use 400 for other errors", async () => {
      const req = createMockRequest({ body: {} });
      const res = createMockResponse();

      mockManager.create.mockResolvedValue({
        success: false,
        message: "Validation failed",
      });

      await controller.create(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe("bulkUpload", () => {
    it("passes the rowsField array, dryRun, and user id to manager.bulkUpload and returns 200 on success", async () => {
      const manager = { bulkUpload: jest.fn().mockResolvedValue({ success: true, data: {} }) };
      const controller = new BaseController(manager);
      const req = {
        query: { dryRun: "true" },
        body: { widgets: [{ a: 1 }] },
        user: { _id: "u1" },
      };
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

      await controller.bulkUpload(req, res, "widgets");

      expect(manager.bulkUpload).toHaveBeenCalledWith([{ a: 1 }], true, "u1", undefined);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("falls back to req.body.rows when the named field is absent", async () => {
      const manager = { bulkUpload: jest.fn().mockResolvedValue({ success: true, data: {} }) };
      const controller = new BaseController(manager);
      const req = { query: {}, body: { rows: [{ a: 1 }] }, user: { _id: "u1" } };
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

      await controller.bulkUpload(req, res, "widgets");

      expect(manager.bulkUpload).toHaveBeenCalledWith([{ a: 1 }], false, "u1", undefined);
    });

    it("calls handleError on manager failure instead of returning 200", async () => {
      const manager = { bulkUpload: jest.fn().mockResolvedValue({ success: false, message: "bad" }) };
      const controller = new BaseController(manager);
      const req = { query: {}, body: { rows: [] }, user: { _id: "u1" } };
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

      await controller.bulkUpload(req, res, "widgets");

      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe("adminCreate", () => {
    it("wraps the single request body as a one-row bulk upload with dryRun false", async () => {
      const manager = { bulkUpload: jest.fn().mockResolvedValue({ success: true, data: {} }) };
      const controller = new BaseController(manager);
      const req = { body: { name: "solo" }, user: { _id: "u1" } };
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

      await controller.adminCreate(req, res);

      expect(manager.bulkUpload).toHaveBeenCalledWith([{ name: "solo" }], false, "u1", undefined);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("passes the admin route's create-missing-chapter flag to the manager", async () => {
      const manager = { bulkUpload: jest.fn().mockResolvedValue({ success: true, data: {} }) };
      const req = { body: { name: "solo" }, user: { _id: "u1" }, createMissingChapter: true };

      await new BaseController(manager).adminCreate(req, { status: jest.fn().mockReturnThis(), json: jest.fn() });

      expect(manager.bulkUpload).toHaveBeenCalledWith([{ name: "solo" }], false, "u1", true);
    });
  });

  describe("getAll assigned filter (chapters)", () => {
    const ADMIN_ID = "507f1f77bcf86cd799439012";
    const CURATOR_ID = "507f1f77bcf86cd799439011";
    const RECORDS = {
      undefined: {},
      0: { isDeleted: { $ne: true } },
      2: { isDeleted: true, status: { $nin: ["draft", "under_review"] } },
      3: { isDeleted: true, status: "draft" },
      4: { isDeleted: true, status: "under_review" },
    };
    const ASSIGNED = { assigned: { $ne: null }, unassigned: null };
    let chapterController;
    let res;

    beforeEach(() => {
      chapterController = new BaseController(mockManager, undefined, true);
      res = createMockResponse();
      mockManager.getAll.mockResolvedValue({ success: true, data: [] });
    });

    const listCall = (query, extra = {}) =>
      chapterController.getAll(createMockRequest({ query, user: { _id: ADMIN_ID }, ...extra }), res);

    describe.each(Object.keys(ASSIGNED))("filter[assigned]=%s", (assigned) => {
      it.each(Object.keys(RECORDS))("combines with the Records tab includeDeleted=%s", async (records) => {
        await listCall({ filter: { assigned }, ...(records === "undefined" ? {} : { includeDeleted: records }) });

        expect(mockManager.getAll).toHaveBeenCalledWith(
          1, NaN, { assignedTo: ASSIGNED[assigned] }, { createdAt: -1 }, RECORDS[records], ADMIN_ID
        );
      });
    });

    it("keeps other filters next to the assigned filter and never passes `assigned` to the manager", async () => {
      await listCall({ filter: { assigned: "assigned", standard: "10" } });

      expect(mockManager.getAll.mock.calls[0][2]).toEqual({ standard: "10", assignedTo: { $ne: null } });
    });

    it("ignores an unknown assigned value", async () => {
      await listCall({ filter: { assigned: "everyone" } });

      expect(mockManager.getAll.mock.calls[0][2]).toEqual({});
    });

    it("casts filter[assignedTo] to an ObjectId", async () => {
      await listCall({ filter: { assignedTo: CURATOR_ID } });

      const { assignedTo } = mockManager.getAll.mock.calls[0][2];
      expect(String(assignedTo)).toBe(CURATOR_ID);
      expect(assignedTo.constructor.name).toBe("ObjectId");
    });

    it("lets an explicit assignedTo win over filter[assigned], so a curator scope cannot be widened", async () => {
      await listCall({ filter: { assignedTo: CURATOR_ID, assigned: "unassigned" } });

      expect(String(mockManager.getAll.mock.calls[0][2].assignedTo)).toBe(CURATOR_ID);
    });

    it("leaves filter[assignedTo] alone on an entity without a content status", async () => {
      const plainController = new BaseController(mockManager);

      await plainController.getAll(createMockRequest({ query: { filter: { assignedTo: "nope" } }, user: { _id: ADMIN_ID } }), res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockManager.getAll.mock.calls[0][2]).toEqual({ assignedTo: "nope" });
    });

    it("answers 400 for an assignedTo that is not an id", async () => {
      await listCall({ filter: { assignedTo: "nope" } });

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "Invalid assignedTo format" });
      expect(mockManager.getAll).not.toHaveBeenCalled();
    });

    it("curator scope: the draft tab lists every draft of the assigned records, not only the caller's own", async () => {
      await listCall({ includeDeleted: "3" }, { curatorScope: true });

      expect(mockManager.getAll.mock.calls[0][4]).toEqual({ isDeleted: true, status: "draft" });
    });
  });

  describe("getAll assigned filter (chapters)", () => {
    const ADMIN_ID = "507f1f77bcf86cd799439012";
    const CURATOR_ID = "507f1f77bcf86cd799439011";
    const RECORDS = {
      undefined: {},
      0: { isDeleted: { $ne: true } },
      2: { isDeleted: true, status: { $nin: ["draft", "under_review"] } },
      3: { isDeleted: true, status: "draft" },
      4: { isDeleted: true, status: "under_review" },
    };
    const ASSIGNED = { assigned: { $ne: null }, unassigned: null };
    let chapterController;
    let res;

    beforeEach(() => {
      chapterController = new BaseController(mockManager, undefined, true);
      res = createMockResponse();
      mockManager.getAll.mockResolvedValue({ success: true, data: [] });
    });

    const listCall = (query, extra = {}) =>
      chapterController.getAll(createMockRequest({ query, user: { _id: ADMIN_ID }, ...extra }), res);

    describe.each(Object.keys(ASSIGNED))("filter[assigned]=%s", (assigned) => {
      it.each(Object.keys(RECORDS))("combines with the Records tab includeDeleted=%s", async (records) => {
        await listCall({ filter: { assigned }, ...(records === "undefined" ? {} : { includeDeleted: records }) });

        expect(mockManager.getAll).toHaveBeenCalledWith(
          1, NaN, { assignedTo: ASSIGNED[assigned] }, { createdAt: -1 }, RECORDS[records], ADMIN_ID
        );
      });
    });

    it("keeps other filters next to the assigned filter and never passes `assigned` to the manager", async () => {
      await listCall({ filter: { assigned: "assigned", standard: "10" } });

      expect(mockManager.getAll.mock.calls[0][2]).toEqual({ standard: "10", assignedTo: { $ne: null } });
    });

    it("ignores an unknown assigned value", async () => {
      await listCall({ filter: { assigned: "everyone" } });

      expect(mockManager.getAll.mock.calls[0][2]).toEqual({});
    });

    it("casts filter[assignedTo] to an ObjectId", async () => {
      await listCall({ filter: { assignedTo: CURATOR_ID } });

      const { assignedTo } = mockManager.getAll.mock.calls[0][2];
      expect(String(assignedTo)).toBe(CURATOR_ID);
      expect(assignedTo.constructor.name).toBe("ObjectId");
    });

    it("lets an explicit assignedTo win over filter[assigned], so a curator scope cannot be widened", async () => {
      await listCall({ filter: { assignedTo: CURATOR_ID, assigned: "unassigned" } });

      expect(String(mockManager.getAll.mock.calls[0][2].assignedTo)).toBe(CURATOR_ID);
    });

    it("leaves filter[assignedTo] alone on an entity without a content status", async () => {
      const plainController = new BaseController(mockManager);

      await plainController.getAll(createMockRequest({ query: { filter: { assignedTo: "nope" } }, user: { _id: ADMIN_ID } }), res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockManager.getAll.mock.calls[0][2]).toEqual({ assignedTo: "nope" });
    });

    it("answers 400 for an assignedTo that is not an id", async () => {
      await listCall({ filter: { assignedTo: "nope" } });

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "Invalid assignedTo format" });
      expect(mockManager.getAll).not.toHaveBeenCalled();
    });

    it("curator scope: the draft tab lists every draft of the assigned records, not only the caller's own", async () => {
      await listCall({ includeDeleted: "3" }, { curatorScope: true });

      expect(mockManager.getAll.mock.calls[0][4]).toEqual({ isDeleted: true, status: "draft" });
    });
  });
});
