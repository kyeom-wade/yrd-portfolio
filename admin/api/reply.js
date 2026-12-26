// 문의에 답장합니다. 회사 메일(네이버웍스) 계정으로 보내고, 보낸 내용을 문의에 함께 남깁니다.
//
// 필요한 환경변수 (Vercel 프로젝트 설정에서 입력)
//   MAIL_USER      보내는 메일 주소 (예: yrd@yeorumdesign.co.kr)
//   MAIL_PASSWORD  그 계정의 외부 앱 비밀번호 (로그인 비밀번호가 아닙니다)
//   MAIL_HOST      (선택) 기본값 smtp.worksmobile.com
const nodemailer = require('nodemailer');
const { guard, fail, SITE_URL } = require('./_lib');
const { storeReady, mailReady, getInquiry, saveInquiry } = require('./_inquiries');

const MAX = 5000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const lines = s => esc(s).replace(/\r?\n/g, '<br>');

// 답장 아래에 받은 문의를 그대로 붙입니다. 영어 화면에서 보낸 문의에는 영어로 붙입니다.
function compose(inquiry, message) {
  const en = inquiry.lang === 'en';
  const project = inquiry.projectTitle.replace(/\s+/g, ' ');
  const when = new Date(inquiry.createdAt).toLocaleDateString(en ? 'en-US' : 'ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric',
  });
  const link = inquiry.projectId && SITE_URL
    ? `${SITE_URL.replace(/\/+$/, '')}/project-detail.html?id=${encodeURIComponent(inquiry.projectId)}${en ? '&lang=en' : ''}`
    : '';
  const heading = en ? `Your message on ${when}` : `${when}에 남겨주신 문의`;

  return {
    subject: en
      ? `[Yeorum Design] Reply to your inquiry${project ? ` about ${project}` : ''}`
      : `[여름디자인] ${project ? `${project} ` : ''}문의에 답변드립니다`,
    text: [message, '', '----------', heading, project && `${project}${link ? ` ${link}` : ''}`, '', inquiry.message]
      .filter(v => v !== false && v !== undefined).join('\n'),
    html: `<div style="max-width:600px;font-size:15px;line-height:1.7;color:#1c1f24">
<div>${lines(message)}</div>
<div style="margin-top:32px;padding:16px 20px;border-radius:12px;background:#f3f4f5;font-size:14px;color:#4a4d53">
<div style="margin-bottom:8px;color:#6a6e75">${esc(heading)}${project ? ` · ${link ? `<a href="${esc(link)}" style="color:#6a6e75">${esc(project)}</a>` : esc(project)}` : ''}</div>
<div>${lines(inquiry.message)}</div>
</div></div>`,
  };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!guard(req, res, 'POST')) return;

  const { id, message } = req.body || {};
  const reply = typeof message === 'string' ? message.trim() : '';
  if (typeof id !== 'string' || !id) return res.status(400).json({ error: '문의를 찾지 못했어요.' });
  if (!reply) return res.status(400).json({ error: '답장 내용을 입력해 주세요.' });
  if (reply.length > MAX) return res.status(400).json({ error: `답장은 ${MAX}자까지 쓸 수 있어요.` });
  if (!storeReady() || !mailReady()) {
    return res.status(503).json({ error: '메일 보내기가 아직 연결되지 않았어요. 담당자에게 알려 주세요.' });
  }

  let inquiry;
  try {
    inquiry = await getInquiry(id);
  } catch (err) {
    return fail(res, err);
  }
  if (!inquiry) return res.status(404).json({ error: '이미 지워진 문의예요.' });
  if (!EMAIL.test(inquiry.contact)) {
    return res.status(400).json({ error: '전화번호로 남긴 문의라 메일을 보낼 수 없어요.' });
  }

  try {
    const transport = nodemailer.createTransport({
      host: process.env.MAIL_HOST || 'smtp.worksmobile.com',
      port: 465,
      secure: true,
      auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASSWORD },
      connectionTimeout: 8000,
      socketTimeout: 15000,
    });
    await transport.sendMail({
      from: { name: inquiry.lang === 'en' ? 'Yeorum Design' : '여름디자인', address: process.env.MAIL_USER },
      to: { name: '', address: inquiry.contact },
      ...compose(inquiry, reply),
    });
  } catch (err) {
    console.error('답장 메일 보내기 실패:', err.code || '', err.responseCode || '', err.message);
    const auth = err.code === 'EAUTH';
    return res.status(502).json({
      error: auth
        ? '메일 계정에 로그인하지 못했어요. 메일 비밀번호 설정을 확인해 주세요.'
        : '메일을 보내지 못했어요. 주소를 확인하고 잠시 뒤 다시 시도해 주세요.',
    });
  }

  // 여기서부터는 메일이 이미 나간 뒤입니다. 기록에 실패해도 다시 보내지 않도록 성공으로 답합니다.
  const next = {
    ...inquiry,
    done: true,
    replies: [...(inquiry.replies || []), { message: reply, sentAt: new Date().toISOString() }],
  };
  let recorded = true;
  try {
    await saveInquiry(next);
  } catch (err) {
    console.error(err);
    recorded = false;
  }
  res.status(200).json({ item: next, recorded });
};
