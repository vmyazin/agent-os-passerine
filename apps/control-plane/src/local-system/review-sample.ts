import { createHash } from 'node:crypto';

export function demoEnabled() {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.AGENTOS_E2E_SEED === 'enabled' &&
    process.env.AGENTOS_REPOSITORY === 'memory'
  );
}
export function reviewSample(current: boolean) {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Session log</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;font:18px system-ui;color:#182d2b;background:#e6efe9;background-image:radial-gradient(#cfded6 1px, transparent 1px);background-size:20px 20px}
main{width:min(560px,91vw);background:#fcfdf8;padding:clamp(24px,5vw,54px);box-shadow:0 24px 60px #243c3120;border:1px solid #c6d6cf;border-radius:24px}
header{display:flex;justify-content:space-between;align-items:center;font-size:16px;font-weight:600}strong{font-size:22px}header span{color:#496553}h1{font:normal clamp(40px,7vw,62px)/1 Georgia;margin:42px 0 16px;letter-spacing:-.04em}
p{color:#496553}figure{display:flex;gap:8px;margin:25px 0 35px;height:18px}i{background:#dce6de;border-radius:8px;flex:1}i.done{background:#4c9176}button{border:0;border-radius:12px;padding:18px 24px;background:#193c33;font:600 18px system-ui;color:white;width:100%;cursor:pointer}
</style><main><header><strong>◒ Quiet hours</strong><span>Today</span></header>
<h1>Deep work</h1><p aria-live="polite">2 sessions completed</p>
${current ? '<figure><i class="done"></i><i class="done"></i><i></i><i></i><i></i></figure>' : ''}
<button>Add a session</button></main>
<script>let count=2;document.querySelector("button").onclick=()=>{count++;document.querySelector("p").textContent=count+" sessions completed";document.querySelectorAll("i").forEach((el,i)=>el.classList.toggle("done",i<count))}</script></html>`;
  return {
    html,
    sha: createHash('sha256').update(html).digest('hex').slice(0, 40),
    id: current ? 'e2e-visual-b' : 'e2e-visual-a',
  };
}
