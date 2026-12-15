const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/sisCampus.controller');

/**
 * Hostel, library and stores. Routes let staff in; the service checks duties
 * (wardens, librarians) and that only the school admin approves purchases or waives fines.
 */
const router = express.Router();
const staff = [protect, authorize('admin', 'registrar', 'teacher')];
const office = [protect, authorize('admin', 'registrar')];
const readers = [protect, authorize('admin', 'registrar', 'teacher', 'student')];

router.get('/hostels', staff, c.hostels);
router.post('/hostels', staff, c.createHostel);
router.patch('/hostels/:id', staff, c.updateHostel);
router.get('/hostels/:id/rooms', staff, c.hostelRooms);
router.post('/hostel/beds', staff, c.giveBed);
router.post('/hostel/beds/:id/free', staff, c.freeBed);
router.get('/hostel/out-passes', staff, c.leaves);
router.post('/hostel/out-passes', staff, c.wardenLeave);
router.post('/hostel/out-passes/:id', staff, c.moveLeave);

router.get('/library/settings', staff, c.librarySettings);
router.put('/library/settings', office, c.saveLibrarySettings);
router.get('/library/books', readers, c.books);
router.post('/library/books', staff, c.createBook);
router.patch('/library/books/:id', staff, c.updateBook);
router.post('/library/books/:id/copies', staff, c.addCopies);
router.post('/library/books/:id/copies/:copyId', staff, c.copyStatus);
router.post('/library/issue', staff, c.issue);
router.post('/library/return', staff, c.returnBook);
router.post('/library/loans/:id/renew', readers, c.renew);
router.post('/library/loans/:id/fine', staff, c.fine);
router.get('/library/loans', staff, c.loans);
router.get('/library/me', readers, c.myLibrary);

router.get('/stores/items', office, c.items);
router.post('/stores/items', office, c.createItem);
router.patch('/stores/items/:id', office, c.updateItem);
router.post('/stores/items/:id/move', office, c.moveStock);
router.get('/stores/items/:id', office, c.itemHistory);
router.get('/stores/assets', office, c.assets);
router.post('/stores/assets', office, c.createAsset);
router.patch('/stores/assets/:id', office, c.updateAsset);
router.get('/stores/requests', staff, c.requests);
router.post('/stores/requests', staff, c.createRequest);
router.post('/stores/requests/:id', office, c.moveRequest);

module.exports = router;
