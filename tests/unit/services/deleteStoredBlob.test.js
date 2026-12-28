const fs = require('fs');
const path = require('path');
const { paths } = require('../../../config/paths');
const { createReadStreamForAsset, deleteStoredBlob } = require('../../../services/fileStorage.service');

const DIR = path.join(paths.uploads, 'delete-stored-blob-test');
const asset = (name) => ({ provider: 'local', path: `/uploads/delete-stored-blob-test/${name}` });

describe('deleting a stored file', () => {
  beforeAll(() => fs.mkdirSync(DIR, { recursive: true }));
  afterAll(() => fs.rmSync(DIR, { recursive: true, force: true }));

  it('removes the file without opening it, so nothing can fail after it is gone', async () => {
    fs.writeFileSync(path.join(DIR, 'a.pdf'), 'x');
    const open = jest.spyOn(fs, 'createReadStream');
    await deleteStoredBlob(asset('a.pdf'));
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
    expect(fs.existsSync(path.join(DIR, 'a.pdf'))).toBe(false);
    expect(createReadStreamForAsset(asset('a.pdf'))).toBeNull();
  });

  it('leaves files outside the uploads folder alone', async () => {
    const outside = path.join(paths.uploads, '..', 'package.json');
    await deleteStoredBlob({ provider: 'local', path: '../package.json' });
    expect(fs.existsSync(outside)).toBe(true);
  });
});
