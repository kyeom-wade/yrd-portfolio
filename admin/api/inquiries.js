// 관리자 화면의 문의 목록: 보기(GET) · 확인 표시(PATCH) · 삭제(DELETE)
const { guard, fail } = require('./_lib');
const { storeReady, mailReady, listInquiries, setInquiryDone, removeInquiry } = require('./_inquiries');

const METHODS = ['GET', 'PATCH', 'DELETE'];

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!guard(req, res, METHODS.includes(req.method) ? req.method : 'GET')) return;
  if (!storeReady()) {
    return res.status(200).json({ ready: false, items: [] });
  }

  try {
    if (req.method === 'GET') {
      return res.status(200).json({ ready: true, mailReady: mailReady(), items: await listInquiries() });
    }
    const { id, done } = req.body || {};
    if (typeof id !== 'string' || !id) return res.status(400).json({ error: '문의를 찾지 못했어요.' });
    if (req.method === 'DELETE') {
      await removeInquiry(id);
      return res.status(200).json({ ok: true });
    }
    const item = await setInquiryDone(id, done === true);
    if (!item) return res.status(404).json({ error: '이미 지워진 문의예요.' });
    res.status(200).json({ item });
  } catch (err) {
    fail(res, err);
  }
};
