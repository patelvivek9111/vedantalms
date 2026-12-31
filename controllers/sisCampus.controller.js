const s = require('../services/sis/campus.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, user: req.user, ip: req.ip, requestId: req.requestId };
}

function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      res.status(created ? 201 : 200).json({ success: true, data: await fn(req, ctxFrom(req)) });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
      if (err.code === 11000) return res.status(409).json({ success: false, message: 'That is already taken', code: 'DUPLICATE' });
      console.error('Campus request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

// Hostel
exports.hostels = handle((req, ctx) => s.listHostels(ctx));
exports.createHostel = handle((req, ctx) => s.saveHostel(ctx, null, req.body), { created: true });
exports.updateHostel = handle((req, ctx) => s.saveHostel(ctx, req.params.id, req.body));
exports.hostelRooms = handle((req, ctx) => s.hostelRooms(ctx, req.params.id));
exports.giveBed = handle((req, ctx) => s.giveBed(ctx, req.body), { created: true });
exports.freeBed = handle((req, ctx) => s.freeBed(ctx, req.params.id));
exports.leaves = handle((req, ctx) => s.leaveList(ctx, req.query));
exports.wardenLeave = handle((req, ctx) => s.wardenLeave(ctx, req.body), { created: true });
exports.moveLeave = handle((req, ctx) => s.moveLeave(ctx, req.params.id, req.body));
// Library
exports.librarySettings = handle((req, ctx) => s.librarySettings(ctx));
exports.saveLibrarySettings = handle((req, ctx) => s.saveLibrarySettings(ctx, req.body));
exports.books = handle((req, ctx) => s.searchBooks(ctx, req.query));
exports.createBook = handle((req, ctx) => s.saveBook(ctx, null, req.body), { created: true });
exports.updateBook = handle((req, ctx) => s.saveBook(ctx, req.params.id, req.body));
exports.addCopies = handle((req, ctx) => s.addCopies(ctx, req.params.id, req.body), { created: true });
exports.copyStatus = handle((req, ctx) => s.setCopyStatus(ctx, req.params.id, req.params.copyId, req.body));
exports.issue = handle((req, ctx) => s.issueBook(ctx, req.body), { created: true });
exports.returnBook = handle((req, ctx) => s.returnBook(ctx, req.body));
exports.renew = handle((req, ctx) => s.renewBook(ctx, req.params.id));
exports.fine = handle((req, ctx) => s.settleFine(ctx, req.params.id, req.body));
exports.loans = handle((req, ctx) => s.loans(ctx, req.query));
exports.myLibrary = handle((req, ctx) => s.myLibrary(ctx));
// Stores
exports.items = handle((req, ctx) => s.listItems(ctx, req.query));
exports.createItem = handle((req, ctx) => s.saveItem(ctx, null, req.body), { created: true });
exports.updateItem = handle((req, ctx) => s.saveItem(ctx, req.params.id, req.body));
exports.moveStock = handle((req, ctx) => s.moveStock(ctx, req.params.id, req.body));
exports.itemHistory = handle((req, ctx) => s.itemHistory(ctx, req.params.id));
exports.assets = handle((req, ctx) => s.listAssets(ctx, req.query));
exports.createAsset = handle((req, ctx) => s.saveAsset(ctx, null, req.body), { created: true });
exports.updateAsset = handle((req, ctx) => s.saveAsset(ctx, req.params.id, req.body));
exports.requests = handle((req, ctx) => s.listRequests(ctx, req.query));
exports.createRequest = handle((req, ctx) => s.createRequest(ctx, req.body), { created: true });
exports.moveRequest = handle((req, ctx) => s.moveRequest(ctx, req.params.id, req.body));
// Parent
exports.parentCampus = handle((req, ctx) => s.parentCampus(ctx, req.params.studentId));
exports.parentLeave = handle((req, ctx) => s.parentRequestLeave(ctx, req.params.studentId, req.body), { created: true });
