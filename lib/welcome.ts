// Welcome email, sent once a new user confirms their email address (api/verify.ts).
// Uses Resend, like the confirmation email: RESEND_API_KEY and BULDEE_EMAIL_FROM.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function sendWelcome(email: string, first = "", home = "/"): Promise<boolean> {
  const key = process.env.RESEND_API_KEY, from = process.env.BULDEE_EMAIL_FROM;
  if (!key || !from) return false;
  const name = first.replace(/[\r\n\t]+/g, " ").trim().slice(0, 40);
  const site = process.env.BULDEE_SITE_URL ?? "https://buldee.ai";
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#13203a;max-width:560px">
<p style="font-size:28px;font-weight:800;margin:0 0 16px">Buld<span style="color:#c97a12">ee</span></p>
<p>Hi${name ? " " + esc(name) : ""},</p>
<p>Welcome to Buldee. Your account is active, and you have <b>three take offs for free</b>.</p>
<p style="margin-bottom:6px"><b>How to get your first take off:</b></p>
<ol style="margin-top:0;padding-left:20px">
<li>Log in and finish your profile (name, company, phone and work email).</li>
<li>Upload the whole bid set: drawings, specs, addenda and site photos.</li>
<li>Pick <b>Job Take Off</b>. Buldee builds the quantities in an Excel file on the Buldee Estimate Template.</li>
</ol>
<p><a href="${site}${home}#profile" style="display:inline-block;background:#1f4e9e;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600">Go to my profile</a></p>
<p style="color:#5b6678;font-size:13px">More tools are coming soon: Schedule, Estimate, RFI, PCO, SOV, Submittal Schedule, Delay Notice, Closeout Package and As Built Drawings.</p>
</div>`;
  const text = `Hi${name ? " " + name : ""},\n\nWelcome to Buldee. Your account is active, and you have three take offs for free.\n\nHow to get your first take off:\n1. Log in and finish your profile (name, company, phone and work email).\n2. Upload the whole bid set: drawings, specs, addenda and site photos.\n3. Pick Job Take Off. Buldee builds the quantities in an Excel file on the Buldee Estimate Template.\n\nGo to my profile: ${site}${home}#profile\n\nMore tools are coming soon: Schedule, Estimate, RFI, PCO, SOV, Submittal Schedule, Delay Notice, Closeout Package and As Built Drawings.`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [email], subject: "Welcome to Buldee: your three free take offs are ready", html, text }),
  });
  return r.ok;
}
