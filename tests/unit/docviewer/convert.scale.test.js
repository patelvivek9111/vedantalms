const convertService = require('../../../services/docviewer/convert.service');

describe('docviewer convert scale helpers', () => {
  const prev = process.env.DOCVIEWER_CONVERT_CONCURRENCY;

  afterEach(() => {
    if (prev == null) delete process.env.DOCVIEWER_CONVERT_CONCURRENCY;
    else process.env.DOCVIEWER_CONVERT_CONCURRENCY = prev;
  });

  it('caps convert concurrency via env (default 2, max 8)', () => {
    delete process.env.DOCVIEWER_CONVERT_CONCURRENCY;
    expect(convertService.maxConvertConcurrency()).toBe(2);
    process.env.DOCVIEWER_CONVERT_CONCURRENCY = '4';
    expect(convertService.maxConvertConcurrency()).toBe(4);
    process.env.DOCVIEWER_CONVERT_CONCURRENCY = '99';
    expect(convertService.maxConvertConcurrency()).toBe(8);
  });
});
