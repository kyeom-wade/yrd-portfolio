// 사이트 내용(JSON 다섯 개)을 한 번에 읽어 옵니다.
const { REPO, BRANCH, SITE_URL, FILES, guard, gh, fail } = require('./_lib');

module.exports = async (req, res) => {
  if (!guard(req, res, 'GET')) return;
  res.setHeader('Cache-Control', 'no-store');

  try {
    const ref = encodeURIComponent(BRANCH);
    const loaded = await Promise.all(FILES.map(async name => {
      const data = await gh(`/contents/web/data/${name}.json?ref=${ref}`);
      const text = Buffer.from(data.content, 'base64').toString('utf8');
      return [name, { sha: data.sha, content: JSON.parse(text) }];
    }));
    res.status(200).json({
      repo: REPO,
      branch: BRANCH,
      siteUrl: SITE_URL,
      files: Object.fromEntries(loaded),
    });
  } catch (err) {
    fail(res, err);
  }
};
