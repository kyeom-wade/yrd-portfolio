// 이미지 한 장을 GitHub에 "임시 보관"합니다.
// 여기서는 커밋을 만들지 않습니다. 저장 버튼을 누를 때 내용과 함께 한 번에 커밋됩니다.
const { guard, gh, fail } = require('./_lib');

const MAX_BASE64 = 4 * 1024 * 1024; // 서버 함수가 받을 수 있는 크기 한도 안쪽

module.exports = async (req, res) => {
  if (!guard(req, res, 'POST')) return;

  const data = req.body && req.body.data;
  if (typeof data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(data)) {
    return res.status(400).json({ error: '이미지를 읽지 못했어요. 다른 파일로 다시 시도해 주세요.' });
  }
  if (data.length > MAX_BASE64) {
    return res.status(413).json({ error: '이미지가 너무 커요. 더 작은 파일로 올려 주세요.' });
  }

  try {
    const blob = await gh('/git/blobs', { method: 'POST', body: { content: data, encoding: 'base64' } });
    res.status(200).json({ sha: blob.sha });
  } catch (err) {
    fail(res, err);
  }
};
