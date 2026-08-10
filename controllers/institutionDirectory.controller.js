const {
  searchInstitutions,
  getInstitutionByCode,
  buildCrossHostLoginUrl,
  isMarketingHost,
} = require('../services/tenancy/institutionDirectory.service');
const AccountDomain = require('../models/accountDomain.model');

function hostFromRequest(req) {
  const forwarded = req.get('x-forwarded-host');
  const raw = forwarded || req.get('host') || '';
  return AccountDomain.normalizeHost(raw.split(',')[0]);
}

/** GET /api/institutions/search?q= */
exports.search = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      return res.json({ success: true, data: [] });
    }
    const data = await searchInstitutions(q, { limit: req.query.limit });
    return res.json({ success: true, count: data.length, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/** GET /api/institutions/:code */
exports.getByCode = async (req, res) => {
  try {
    const institution = await getInstitutionByCode(req.params.code);
    if (!institution) {
      return res.status(404).json({ success: false, message: 'Institution not found' });
    }

    const currentHost = hostFromRequest(req);
    const protocol = req.secure || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
    const crossHostLoginUrl = buildCrossHostLoginUrl(institution, { currentHost, protocol });

    return res.json({
      success: true,
      data: {
        ...institution,
        loginPath: crossHostLoginUrl || `/login?account=${encodeURIComponent(institution.code)}`,
        crossHostLoginUrl,
        isMarketingPortal: isMarketingHost(currentHost),
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
