// 고친 내용과 새로 올린 이미지를 커밋 하나로 묶어 저장합니다.
// 커밋이 하나라서 사이트 배포도 한 번만 돕니다.
const { BRANCH, FILES, guard, gh, GitHubError, blobSha, fail } = require('./_lib');

// 이미지는 web/images/uploads/폴더/파일 자리에만 둘 수 있습니다.
const IMAGE_PATH = /^images\/uploads\/[^/\\]+\/[A-Za-z0-9._-]+\.(jpe?g|png|webp)$/;
const SHA = /^[0-9a-f]{40}$/;

module.exports = async (req, res) => {
  if (!guard(req, res, 'POST')) return;

  const { files = [], images = [], message = '내용 수정' } = req.body || {};

  const filesOk = Array.isArray(files) && files.length > 0 && files.every(f =>
    f && FILES.includes(f.name) && f.content && typeof f.content === 'object');
  const imagesOk = Array.isArray(images) && images.every(i =>
    i && typeof i.path === 'string' && IMAGE_PATH.test(i.path) && !i.path.includes('..') && SHA.test(i.sha));
  if (!filesOk || !imagesOk) {
    return res.status(400).json({ error: '저장할 내용을 읽지 못했어요. 새로고침한 뒤 다시 시도해 주세요.' });
  }

  try {
    const ref = await gh(`/git/ref/heads/${BRANCH}`);
    const head = ref.object.sha;
    const commit = await gh(`/git/commits/${head}`);

    // 내가 화면을 연 뒤에 누가 같은 파일을 고쳤는지 확인합니다.
    const current = await gh(`/contents/web/data?ref=${head}`);
    const currentSha = Object.fromEntries(current.map(f => [f.name.replace(/\.json$/, ''), f.sha]));
    const stale = files.find(f => f.sha && currentSha[f.name] && currentSha[f.name] !== f.sha);
    if (stale) {
      return res.status(409).json({
        error: '다른 곳에서 먼저 수정했어요. 새로고침해서 최신 내용을 확인한 뒤 다시 고쳐 주세요.',
      });
    }

    const texts = files.map(f => [f.name, JSON.stringify(f.content, null, 2) + '\n']);
    const tree = await gh('/git/trees', {
      method: 'POST',
      body: {
        base_tree: commit.tree.sha,
        tree: [
          ...texts.map(([name, text]) => ({
            path: `web/data/${name}.json`, mode: '100644', type: 'blob', content: text,
          })),
          ...images.map(i => ({
            path: `web/${i.path}`, mode: '100644', type: 'blob', sha: i.sha,
          })),
        ],
      },
    });

    const next = await gh('/git/commits', {
      method: 'POST',
      body: { message: `[CMS] ${String(message).slice(0, 100)}`, tree: tree.sha, parents: [head] },
    });

    try {
      await gh(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: next.sha } });
    } catch (err) {
      // 그 사이에 다른 저장이 먼저 들어간 경우
      if (err instanceof GitHubError && err.status === 422) {
        return res.status(409).json({ error: '방금 다른 저장과 겹쳤어요. 저장을 한 번 더 눌러 주세요.' });
      }
      throw err;
    }

    res.status(200).json({
      commit: next.sha,
      files: Object.fromEntries(texts.map(([name, text]) => [name, blobSha(text)])),
    });
  } catch (err) {
    fail(res, err);
  }
};
