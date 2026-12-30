// End-to-end MVP checks in Chrome for Testing (headless). Run `npm run build` first.
// Usage: node tests/e2e.mjs [--engine=webgpu-fp32] [--skip-pause]
import puppeteer from 'puppeteer';
import http from 'node:http';
import path from 'node:path';
import { spectralSimilarity } from './audio.mjs';
import { freshExtensionScripts } from './profile.mjs';

const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? def;
const engine = arg('engine', 'auto');
const skipPause = process.argv.includes('--skip-pause');
// --browser=/path/to/binary runs the checks in another Chromium browser (e.g. Opera), with its own profile.
const browserPath = arg('browser', undefined);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ARTICLE = `<!doctype html><html><head><title>Test article</title></head><body>
<header><nav><a href="/">Home</a> <a href="/news">News</a> <p>Subscribe to our newsletter for daily updates and offers.</p></nav></header>
<div class="layout">
  <aside><p>Related: Ten tips for better sleep, and why you should drink more water every day.</p></aside>
  <main><h1>Why reading aloud helps</h1>
    <div class="content">
      <p>Listening to text while following along can improve focus. Many people find it easier to stay engaged with long articles this way.</p>
      <p>In 2024, small speech models became good enough to run inside a browser tab. They no longer sound robotic, and they cost nothing to use.</p>
      <p>Dr. Smith's team tested state-of-the-art voices on 1,000 sentences; the results were surprisingly close to human recordings.</p>
      <p>The subscription costs $5.99 per month, which is cheaper than most audiobook services, according to the report.</p>
      <p>Reading along also helps with vocabulary. When you see and hear a word at the same time, it sticks better.</p>
      <p>Finally, it is simply relaxing to close your eyes and let the article read itself to you.</p>
    </div>
  </main>
</div>
<footer><p>Copyright 2026 Example Media. All rights reserved. Privacy policy and terms of use apply.</p></footer>
</body></html>`;

// Shaped like Google Docs' HTML export: scoped c## classes, body class, a comment thread, a footnote.
const GDOC = `<html><head><meta content="text/html; charset=UTF-8" http-equiv="content-type"><style type="text/css">@import url(https://themes.googleusercontent.com/fonts/css?kit=x);.c1{font-weight:700}.c2{background-color:#ffffff;max-width:468pt;padding:72pt 72pt 72pt 72pt}body{color:#000}p{margin:0;font-size:11pt}h1{font-size:20pt}</style></head><body class="c2 doc-content">
<h1 id="h.a"><span>Quarterly plan</span></h1>
<p><span>Our team will ship the reader to more people this quarter.</span><sup><a href="#cmnt1" id="cmnt_ref1">[a]</a></sup><span>&nbsp;The main goal is better voices on slow laptops.</span></p>
<p><span class="c1">Second,</span><span>&nbsp;we will support documents written in Google Docs.</span><sup><a href="#ftnt1" id="ftnt_ref1">[1]</a></sup></p>
<ul><li><span>Fix the remaining highlighting bugs.</span></li><li><span>Measure how long the first sentence takes.</span></li></ul>
<p><span>Finally, we will ask readers what they think and adjust the plan.</span></p>
<hr><div><p><a href="#ftnt_ref1" id="ftnt1">[1]</a><span>&nbsp;Docs draws text on a canvas, so we read the export.</span></p></div>
<div><p><a href="#cmnt_ref1" id="cmnt1">[a]</a><span>Reviewer comment that must never be read aloud.</span></p></div>
</body></html>`;
// A list of entries (like GitHub releases) where the longest entry is the last one.
const RELEASES = `<!doctype html><html><head><title>Releases</title></head><body><header><nav><a href="/">Home</a></nav></header>
<main><h1>Releases</h1>
${[
  ['Version three', 'This newest release adds a jump button to the player. It also lets you change the voice while reading.'],
  ['Version two', 'This release fixes the robotic voice on some computers. The default engine changed to a safer one.'],
  ['Version one', 'The first release could read web pages aloud with natural voices, highlight each word as it was spoken, keep playing in the background, and remember where you stopped. It also had keyboard shortcuts, a floating player with speed control, and a right-click menu for reading a selection, a whole page or a linked PDF document.'],
].map(([t, b]) => `<section class="release"><div class="box"><div class="box-body"><h2>${t}</h2><div class="markdown-body"><p>${b}</p></div></div></div></section>`).join('\n')}
</main></body></html>`;
// Like an e-learning lesson (Articulate Rise): content scrolls inside a panel, blocks are nested deep,
// a closed accordion hides a long transcript that must not be read, and the longest text sits in a
// tab panel 12 levels below its lesson block, with screen-reader-only "(opens in a new tab)" in a link.
// ARIA tabs and an ARIA carousel: closed tabs and hidden slides are read too, and switched to when reading
// reaches them, flip cards (also stacked in a carousel) are read front then back and turned over, and an ARIA accordion section is read (title first) and expanded. The takeaway has double spaces in its HTML (word highlights must not shift).
const deep = (html) => '<div><div><div class="row"><div class="col"><div class="view"><div>' + html + '</div></div></div></div></div></div>';
// A course site that shows the lesson in an iframe from another site (127.0.0.1 vs localhost), like Google Skills.
const FRAMED = (port) => `<!doctype html><html><head><title>Course wrapper</title><style>body{margin:0}iframe{border:0;width:95vw;height:85vh}</style></head><body>
<nav><a href="#">Dashboard</a> <a href="#">Catalog</a> <a href="#">Help</a></nav>
<iframe src="http://127.0.0.1:${port}/framed-lesson" title="Lesson"></iframe>
<footer><a href="#">Terms</a> <a href="#">Privacy</a></footer></body></html>`;
const FRAMED_LESSON = `<!doctype html><html><head><title>Framed lesson</title></head><body><main>
<h1>Framed lesson title</h1>
<p>The framed lesson explains how agents follow instructions. It is shown inside a frame from another site.</p>
<p id="sel">This second paragraph is the one the test selects. Reading the selection starts here.</p>
<p>The third paragraph closes the framed lesson with a short summary of what was covered.</p>
</main></body></html>`;

// A Google Skills lesson (Adapt-style builder): sections with their own ID class and numbered style, the
// longest text inside a tabs section, and flip cards whose sides are marked by class names only.
const EVOLVE = `<!doctype html><html><head><title>Evolve lesson</title></head><body><div class="ev-page"><div class="ev-page-inner">
<div class="ev-region ev-article ev-article-style-12 a1b2c3d401"><div class="ev-block"><p>The evolve lesson opens with a short welcome that sets the scene for the course.</p></div></div>
<div class="ev-region ev-article ev-article-style-3 a1b2c3d402"><div class="ev-block"><div class="ev-tabs">
<div role="tablist"><div role="tab" id="et1" aria-selected="true" aria-controls="ep1">First tab</div><div role="tab" id="et2" aria-selected="false" aria-controls="ep2">Second tab</div></div>
<div role="tabpanel" id="ep1" aria-labelledby="et1"><p>The first tab holds the longest text, with many details, examples, caveats, and notes, so it scores highest, by far, on the page, and it goes on, and on, with commas, to make sure of it.</p></div>
<div role="tabpanel" id="ep2" aria-labelledby="et2" hidden><p>The second tab explains the rest of the topic in a few words.</p></div>
</div></div></div>
<div class="ev-region ev-article ev-article-style-7 a1b2c3d404"><div class="ev-block"><div class="ev-accordion">
<div class="ev-accordion-title" role="button" tabindex="0" aria-expanded="true" aria-controls="eacc1">Scenario comparison</div>
<div id="eacc1"><p>Examined both options with specific context.</p></div>
<button aria-expanded="true" aria-controls="eacc2">Nuanced recommendation</button>
<div id="eacc2" role="region"><h4>Nuanced recommendation</h4><p>Main advice and an exception case.</p></div>
</div></div></div>
<div class="ev-region ev-article ev-article-style-10 a1b2c3d403"><div class="ev-block"><h2>Flip cards section</h2>
<div class="ev-flip-card-item" role="button" tabindex="0"><div class="ev-flip-card-item-front"><p>Front of the evolve card</p></div>
<div class="ev-flip-card-item-back" style="transform: rotateY(-180deg)"><div aria-hidden="true"><p>The back of the evolve card is read as well.</p></div></div></div>
<p>The closing section wraps up the evolve lesson.</p>
<pre><code class="language-python">agent = LlmAgent(name="assistant", instruction="Be helpful")</code></pre>
<p>After the code, the lesson ends.</p></div></div>
</div></div></body></html>`;

// Tabs that build only the open tab's panel, and build it anew on every click (Angular tabs on Google Skills).
const LAZY_TABS = `<!doctype html><html><head><title>Lazy tabs</title></head><body><main><article>
<h1>Three eras lesson</h1>
<p>The lesson begins by explaining how developer workflows changed over the years, in three distinct eras, each with its own tools.</p>
<div class="tab-group"><div role="tablist">
<div role="tab" tabindex="0" id="lt-0" aria-controls="lt-panel-0" aria-selected="true"><span>Era one: prompting</span></div>
<div role="tab" tabindex="0" id="lt-1" aria-controls="lt-panel-1" aria-selected="false"><span>Era two: assistance</span></div>
<div role="tab" tabindex="0" id="lt-2" aria-controls="lt-panel-2" aria-selected="false"><span>Era three: agents</span></div>
</div><div class="panels"></div></div>
<p>After the tabs, the lesson closes with a short note.</p>
</article></main>
<script>
const texts = ['The first era panel says you copy and paste code by hand.', 'The second era panel says an assistant suggests code inline.', 'The third era panel says an agent writes and tests the code.'];
const tabs = [...document.querySelectorAll('[role=tab]')];
const show = (k) => {
  tabs.forEach((t, j) => t.setAttribute('aria-selected', String(j === k)));
  const box = document.querySelector('.panels');
  box.textContent = '';
  setTimeout(() => {
    box.innerHTML = '<div role="tabpanel" id="lt-panel-' + k + '" aria-labelledby="lt-' + k + '"><p>' + texts[k] + '</p></div>';
  }, 30);
};
tabs.forEach((t, k) => t.addEventListener('click', () => show(k)));
show(0);
</script></body></html>`;

// Markers on a picture whose pop-ups are built on click (in a layer at the end of the page), and a flip card
// made with CSS 3D only: both as on Google Skills.
const HOTSPOTS = `<!doctype html><html><head><title>Hotspots</title><style>
.hs{position:relative;width:600px;height:300px}.hs img{width:100%;height:100%;display:block;background:#ccd}.hs button{position:absolute;width:32px;height:32px}
.card{width:300px;height:180px;perspective:800px}.flipper{position:relative;width:100%;height:100%;transform-style:preserve-3d;transition:transform .2s}
.flipped .flipper{transform:rotateY(180deg)}.side{position:absolute;inset:0;backface-visibility:hidden;background:#eee}.side.b{transform:rotateY(180deg)}
</style></head><body><main><article>
<h1>Hotspot lesson</h1>
<p>The lesson explains the loop an agent runs, one step at a time, with a picture that has a marker on each step to explain it.</p>
<div class="hs-group"><span>Click each marker to reveal content</span><div class="hs"><img alt="Loop">
<button aria-label="Open hotspot overlay" aria-haspopup="dialog" aria-owns="ov-0" style="top:40%;left:10%"><span>1</span></button>
<button aria-label="Open hotspot overlay" aria-haspopup="dialog" aria-owns="ov-1" style="top:40%;left:60%"><span>2</span></button>
</div></div>
<p>Between the picture and the card comes a sentence.</p>
<div class="card" id="card"><div class="flipper"><div class="side f"><p>The card front asks a question.</p><button id="flip">Flip</button></div>
<div class="side b"><p>The card back gives the answer.</p></div></div></div>
<p>After the card comes an accordion.</p>
<acc-item id="acc-step" title="Step one: kickoff"><p>The kickoff step locks in the goal and the scope.</p></acc-item>
<div class="lg"><img alt="Pipeline" style="width:400px;height:200px;display:block;background:#dde"><ol>
<li><button class="lg-m" aria-controls="bub-0" aria-expanded="false" aria-label="Marker, Plan marker, 1, Not viewed"><i class="icon" aria-hidden="true"></i></button><div class="bubble"><dialog id="bub-0" aria-hidden="true"><h2><span>Plan marker</span></h2><button aria-label="Close modal">x</button><div class="desc" aria-hidden="true"><p>The plan bubble says what the team wants to reach.</p></div></dialog></div></li>
<li><button class="lg-m" aria-controls="bub-1" aria-expanded="false" aria-label="Marker, Ship marker, 2, Not viewed"><i class="icon" aria-hidden="true"></i></button><div class="bubble"><dialog id="bub-1" aria-hidden="true"><h2><span>Ship marker</span></h2><button aria-label="Close modal">x</button><div class="desc" aria-hidden="true"><p>The ship bubble says the agent goes live.</p></div></dialog></div></li>
</ol></div>
<p>The lesson ends after the accordion.</p>
</article></main><div id="overlays"></div>
<script>
customElements.define('acc-item', class extends HTMLElement {
  connectedCallback() {
    const s = this.attachShadow({ mode: 'open' });
    s.innerHTML = '<style>.r{visibility:hidden;height:0}.open .r{visibility:visible;height:auto}</style><div class="w"><div role="button" tabindex="0" id="h" aria-controls="r" aria-expanded="false"><span>' + this.getAttribute('title') + '</span><mat-icon>keyboard_arrow_down</mat-icon></div><div role="region" class="r" id="r"><slot></slot></div></div>';
    const h = s.getElementById('h');
    h.addEventListener('click', () => { const open = h.getAttribute('aria-expanded') !== 'true'; h.setAttribute('aria-expanded', String(open)); s.querySelector('.w').classList.toggle('open', open); });
  }
});
const pops = [['Reason step', 'The reason pop-up says the model plans the next step.'], ['Act step', 'The act pop-up says the agent calls a tool.']];
const box = document.getElementById('overlays');
document.querySelectorAll('.hs button').forEach((b, k) => b.addEventListener('click', () => {
  const wasOpen = !!document.getElementById('ov-' + k);
  box.textContent = '';
  if (wasOpen) return;
  setTimeout(() => { box.innerHTML = '<div role="dialog" id="ov-' + k + '"><h3>' + pops[k][0] + '</h3><p>' + pops[k][1] + '</p></div>'; }, 30);
}));
// Articulate Rise labeled graphic: each marker opens its bubble (a dialog) and un-hides its description.
document.querySelectorAll('.lg-m').forEach((m) => m.addEventListener('click', () => {
  const open = m.getAttribute('aria-expanded') !== 'true';
  document.querySelectorAll('.lg-m').forEach((o) => {
    const d = document.getElementById(o.getAttribute('aria-controls'));
    const on = o === m && open;
    o.setAttribute('aria-expanded', String(on)); d.open = on; d.setAttribute('aria-hidden', String(!on));
    d.querySelector('.desc').setAttribute('aria-hidden', String(!on));
  });
}));
document.getElementById('flip').addEventListener('click', () => document.getElementById('card').classList.toggle('flipped'));
</script></body></html>`;

// A lesson whose later sections show text only on click (Google Skills): one long text section, then a video
// whose transcript sits in a collapsed custom-element accordion, a short title, and markers on a picture.
const QUIET_SECTIONS = `<!doctype html><html><head><title>Quiet sections</title><style>
.hs{position:relative;width:600px;height:300px}.hs img{width:100%;height:100%;display:block;background:#ccd}.hs button{position:absolute;width:32px;height:32px}
</style></head><body><div class="lesson">
<div class="sec"><div class="rt"><h1>Skills course</h1><p>Imagine a new employee who forgets everything overnight, and has to reread the whole company handbook every single morning, which is slow.</p><p>Agent skills turn your assistant into a team member who knows the rules, and reads the manual only when it needs to, which saves time.</p></div></div>
<div class="sec"><acc-item title="Transcript"><p>The transcript says skills are portable handbooks for agents.</p></acc-item></div>
<div class="sec"><div class="rt"><p><strong>Course outline</strong></p></div></div>
<div class="sec"><div class="hs"><img alt="Modules">
<button aria-label="Open hotspot overlay" aria-haspopup="dialog" aria-owns="qo-0" style="top:80%;left:20%">+</button>
<button aria-label="Open hotspot overlay" aria-haspopup="dialog" aria-owns="qo-1" style="top:80%;left:70%">+</button>
</div></div>
</div><div id="overlays"></div>
<script>
customElements.define('acc-item', class extends HTMLElement {
  connectedCallback() {
    const s = this.attachShadow({ mode: 'open' });
    s.innerHTML = '<style>.r{visibility:hidden;height:0}.open .r{visibility:visible;height:auto}</style><div class="w"><div role="button" tabindex="0" id="h" aria-controls="r" aria-expanded="false"><span>' + this.getAttribute('title') + '</span></div><div role="region" class="r" id="r"><slot></slot></div></div>';
    const h = s.getElementById('h');
    h.addEventListener('click', () => { const open = h.getAttribute('aria-expanded') !== 'true'; h.setAttribute('aria-expanded', String(open)); s.querySelector('.w').classList.toggle('open', open); });
  }
});
const pops = [['Module one', 'Module one explores a retail use case.'], ['Module two', 'Module two builds custom skills.']];
const box = document.getElementById('overlays');
document.querySelectorAll('.hs button').forEach((b, k) => b.addEventListener('click', () => {
  const wasOpen = !!document.getElementById('qo-' + k);
  box.textContent = '';
  if (wasOpen) return;
  setTimeout(() => { box.innerHTML = '<div role="dialog" id="qo-' + k + '"><h3>' + pops[k][0] + '</h3><p>' + pops[k][1] + '</p></div>'; }, 30);
}));
</script></body></html>`;

// A course overview (Google Skills): the description and the badge text sit in nested containers, the badge
// text scoring a little higher, with buttons built as custom elements.
const OVERVIEW = `<!doctype html><html><head><meta charset="utf-8"><title>Overview</title></head><body>
<nav><a href="/">Dashboard</a> <a href="/catalog">Catalog</a></nav>
<main><div class="wrap"><div class="top"><h1>Agents course</h1><x-button>Start</x-button></div>
<div class="desc-section"><div class="desc">Complete the <b>Agents course</b> in the agent platform skill badge by completing this course to demonstrate skills in the following: framing real-world agent problems for a team; writing a small tool for the agent to call; preparing a dataset for testing the agent end to end; running the evaluation loop of a small agent until it passes. Explore other content in the agents program.</div>
<div class="badges"><div class="badges-text-section"><div class="badges-text"><p>Skill badges validate your practical knowledge on specific products through hands-on labs and challenge assessments. Earn a badge by completing a course or jump straight into the challenge lab to get your badge today. Badges prove your proficiency, enhance your professional profile, and ultimately lead to more career opportunities.</p></div></div>
<div class="challenge"><div>Ready for a challenge?</div><x-button>Start challenge</x-button></div></div></div>
</div></main>
<footer><a href="/terms">Terms</a></footer>
</body></html>`;

const COURSE = `<!doctype html><html><head><title>Lesson</title><style>html,body{margin:0;height:100%;overflow:hidden}#scroller{height:100%;overflow:auto}.gap{height:1600px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}</style></head><body>
<header class="bar"><h1>Introduction to agents</h1></header>
<div id="scroller"><main><div class="lesson">
${[
  '<h2>Introduction to agents</h2><p>An agent is a software system that works toward a goal for you, usually with a language model. It decides which steps to take, which tools to use, and when the job is done.</p><div class="gap"></div>',
  '<h2>Agents versus chatbots</h2><p>Chatbots follow fixed scripts, answer one question at a time, and stay inside a single source of data. Agents, by contrast, plan several steps, call tools, and keep going until the task is finished.</p>',
  '<div class="tabs">' + '<div>'.repeat(4) + '<div class="tab-panel"><p>Business users can build agents without code, using tools like <a href="#">Agent Designer<span class="sr">(opens in a new tab)</span></a> and visual workflow builders, which guide them step by step, suggest actions, connect to data, and publish the finished agent for the whole team.</p><p>Developers, meanwhile, write agents in code with an open-source kit, test them locally, deploy them to managed runtimes, and watch them with logs, traces, and evaluations.</p></div><div class="tab-panel" style="display:none"><p>Hidden tab text.</p></div>' + '</div>'.repeat(4) + '</div>',
  '<section class="accordion"><button>Show transcript</button><section class="accordion__content" style="display:none"><p>Speaker one: this hidden transcript is long, much longer than anything else on the page, and it rambles on about many things, one after another, with commas, clauses, asides, and more commas, so that a text-length score would pick it first.</p><p>Speaker two: indeed, and it keeps going, sentence after sentence, paragraph after paragraph, none of which is visible on the screen.</p></section></section>',
  '<div class="aria-tabs"><div role="tablist"><button role="tab" id="tab-a" aria-controls="panel-a" aria-selected="true">Overview</button><button role="tab" id="tab-b" aria-controls="panel-b" aria-selected="false">Pricing</button></div><div role="tabpanel" id="panel-a"><p>The overview tab says what agents do.</p></div><div role="tabpanel" id="panel-b" hidden><p>The pricing tab explains what agents cost to run.</p></div></div>',
  '<div class="acc"><h3><button aria-expanded="false" aria-controls="acc-1" id="acc-btn">Usage limits</button></h3><section id="acc-1" style="display:none"><p>The usage limits section explains quotas.</p></section></div>',
  '<div role="region" aria-roledescription="carousel" aria-label="Steps"><button aria-label="Previous slide">‹</button><button aria-label="Next slide">›</button><div class="slides"><div role="group" aria-roledescription="slide"><p>Step one is to plan the task.</p></div><div role="group" aria-roledescription="slide" hidden inert><p>Step two is to connect the tools.</p></div></div></div>',
  '<div role="region" aria-roledescription="carousel" class="cards"><button aria-label="Next card slide">›</button><div role="group" aria-roledescription="slide"><div class="flashcard"><div role="group" aria-label="Front of card"><button class="flip"></button><p>Card one asks which tool to use.</p></div><div role="group" aria-label="Back of card" inert style="opacity:0"><div class="flip-tooltip" aria-hidden="true">Click to flip</div><div class="desc" aria-hidden="true"><p>Card one answers with the right tool.</p></div></div></div></div><div role="group" aria-roledescription="slide" hidden inert style="display:block;visibility:hidden"><div class="flashcard"><div role="group" aria-label="Front of card"><button class="flip"></button><p>Card two asks which tool to use.</p></div><div role="group" aria-label="Back of card" inert style="opacity:0"><div class="flip-tooltip" aria-hidden="true">Click to flip</div><div class="desc" aria-hidden="true"><p>Card two answers with the right tool.</p></div></div></div></div></div>',
  '<h2>Key takeaway</h2><p>Agents  plan,  use tools, and carry a task through to the end, within the limits you set. They are used for travel, scheduling, support, and software work.</p>',
].map((b) => '<div class="block">' + deep(b) + '</div>').join('\n')}
</div></main></div>
<script>
for (const t of document.querySelectorAll('[role=tab]')) t.onclick = () => {
  for (const u of document.querySelectorAll('[role=tab]')) {
    u.setAttribute('aria-selected', String(u === t));
    document.getElementById(u.getAttribute('aria-controls')).hidden = u !== t;
  }
};
// Flip cards: the front's button turns the card over; the stack's next button shows the next card
// (inactive cards are hidden with visibility, like Rise's stacked flashcards).
for (const f of document.querySelectorAll('.flip')) f.onclick = () => {
  const card = f.closest('.flashcard'), back = card.querySelector('[aria-label="Back of card"]');
  back.inert = false; back.style.opacity = '1'; back.querySelector('.desc').removeAttribute('aria-hidden');
  card.querySelector('[aria-label="Front of card"]').inert = true;
};
document.querySelector('[aria-label="Next card slide"]').onclick = () => {
  const ss = [...document.querySelectorAll('.cards > [aria-roledescription=slide]')], i = ss.findIndex((s) => !s.hidden);
  if (i < ss.length - 1) setTimeout(() => ss.forEach((s, k) => { s.hidden = s.inert = k !== i + 1; s.style.visibility = k === i + 1 ? '' : 'hidden'; }), 200);
};
const accBtn = document.getElementById('acc-btn');
accBtn.onclick = () => {
  const open = accBtn.getAttribute('aria-expanded') !== 'true';
  accBtn.setAttribute('aria-expanded', String(open));
  document.getElementById('acc-1').style.display = open ? '' : 'none';
};
// Like Rise: the slide changes after an animation.
const slides = [...document.querySelectorAll('[aria-roledescription=slide]')];
const go = (d) => setTimeout(() => {
  const i = slides.findIndex((s) => !s.hidden), j = Math.min(Math.max(i + d, 0), slides.length - 1);
  slides.forEach((s, k) => { s.hidden = k !== j; s.inert = k !== j; });
}, 300);
document.querySelector('[aria-label="Next slide"]').onclick = () => go(1);
document.querySelector('[aria-label="Previous slide"]').onclick = () => go(-1);
</script></body></html>`;
// Blocks that load as they scroll into view (like Rise lessons): one loads as the end comes into view,
// the last only after scrolling further.
const LAZY = `<!doctype html><html><head><title>Lazy lesson</title><style>p{margin:0 0 1em}.pad{height:900px}</style></head><body><main><article id="a">
<h1>Lazy lesson</h1>
<p>The first paragraph is here from the start, and it is long enough to be the article text.</p>
<p>The second paragraph is also here from the start, with a few more words to read.</p>
<div id="s1"></div><div class="pad"></div><div id="s2"></div>
</article></main><script>
const add = (after, text) => { const p = document.createElement('p'); p.textContent = text; after.before(p); };
const watch = (id, text) => new IntersectionObserver((es, o) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); setTimeout(() => add(document.getElementById(id), text), 200); } }).observe(document.getElementById(id));
watch('s1', 'This third paragraph loaded while the page was being read.');
watch('s2', 'And this last paragraph loaded only after scrolling further.');
</script></body></html>`;
const OTHER = '<!doctype html><title>Other</title><p>Another page.</p>';

let pdfBytes = null;
let longPdfBytes = null;
// Two A6 pages: the long sentence starts at the bottom of page 1 and ends on page 2; footers carry page numbers.
const CROSS = 'The reader keeps going across the page break because this sentence continues on the next page without stopping anywhere in between, and it should be heard as one.';
const LONG_DOC = `<!doctype html><html><body style="margin:0;font:12pt serif;orphans:1;widows:1"><div style="height:106mm"></div>
<p>${CROSS}</p><p>After that, a short closing sentence ends the document.</p></body></html>`;
const server = http
  .createServer((req, res) => {
    if (req.url === '/lazy') return res.writeHead(200, { 'content-type': 'text/html' }).end(LAZY);
    if (req.url === '/course') return res.writeHead(200, { 'content-type': 'text/html' }).end(COURSE);
    if (req.url === '/framed') return res.writeHead(200, { 'content-type': 'text/html' }).end(FRAMED(server.address().port));
    if (req.url === '/framed-lesson') return res.writeHead(200, { 'content-type': 'text/html' }).end(FRAMED_LESSON);
    if (req.url === '/hotspots') return res.writeHead(200, { 'content-type': 'text/html' }).end(HOTSPOTS);
    if (req.url === '/overview') return res.writeHead(200, { 'content-type': 'text/html' }).end(OVERVIEW);
    if (req.url === '/quiet-sections') return res.writeHead(200, { 'content-type': 'text/html' }).end(QUIET_SECTIONS);
    if (req.url === '/lazy-tabs') return res.writeHead(200, { 'content-type': 'text/html' }).end(LAZY_TABS);
    if (req.url === '/evolve') return res.writeHead(200, { 'content-type': 'text/html' }).end(EVOLVE);
    if (req.url === '/releases') return res.writeHead(200, { 'content-type': 'text/html' }).end(RELEASES);
    if (req.url === '/gdoc') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(GDOC);
    if (req.url === '/long.pdf') return res.writeHead(200, { 'content-type': 'application/pdf', 'access-control-allow-origin': '*' }).end(longPdfBytes);
    if (req.url === '/doc.pdf') return res.writeHead(200, { 'content-type': 'application/pdf', 'access-control-allow-origin': '*' }).end(pdfBytes);
    res.writeHead(200, { 'content-type': 'text/html' }).end(req.url === '/other' ? OTHER : ARTICLE);
  })
  .listen(0);
const base = `http://localhost:${server.address().port}`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await puppeteer.launch({
  headless: true,
  pipe: true,
  ...(browserPath && { executablePath: browserPath }),
  userDataDir: freshExtensionScripts(path.resolve(browserPath ? `.e2e-profile-${path.basename(browserPath)}` : '.e2e-profile')), // keeps downloaded models cached between runs
  enableExtensions: [path.resolve('dist')],
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'],
});

try {
  {
    const p = await browser.newPage();
    await p.setContent(ARTICLE.replace(/<header>[\s\S]*?<\/header>|<aside>[\s\S]*?<\/aside>|<footer>[\s\S]*?<\/footer>/g, ''));
    pdfBytes = Buffer.from(await p.pdf({ format: 'A4' }));
    await p.setContent(LONG_DOC);
    longPdfBytes = Buffer.from(await p.pdf({ format: 'A6', margin: { top: '10mm', bottom: '15mm', left: '10mm', right: '10mm' }, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font-size:9pt;width:100%;text-align:center"><span class="pageNumber"></span></div>' }));
    await p.close();
  }
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('sw.js'));
  const extId = new URL(sw.url()).host;
  const ext = await browser.newPage();
  await ext.goto(`chrome-extension://${extId}/popup.html`);
  const call = (msg) => ext.evaluate((m) => chrome.runtime.sendMessage({ target: 'sw', ...m }), msg);
  const status = () => call({ type: 'host', payload: { type: 'status' } });
  const setSettings = (s) => ext.evaluate((v) => chrome.storage.sync.set({ settings: { systemVoice: '', ...v } }), s);
  const waitFor = async (fn, ms = 60000) => {
    const end = Date.now() + ms;
    let v;
    while (!(v = await fn()) && Date.now() < end) await sleep(100);
    return v;
  };

  await ext.evaluate(() => chrome.storage.local.remove('positions'));
  await ext.evaluate(() => chrome.storage.local.set({ testMute: true })); // keep the run silent
  await setSettings({ engine, voice: 'af_heart', speed: 1.5 });
  const info = await call({ type: 'hostInfo' });
  check('audio host starts as offscreen document', info.host?.kind === 'offscreen', JSON.stringify(info));

  const page = await browser.newPage();
  await page.goto(`${base}/article`);
  await page.bringToFront();
  const tabId = await ext.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id, `${base}/article`);
  const state = () => page.evaluate(() => {
    const d = document.documentElement.dataset.ttsReader;
    const h = (n) => (CSS.highlights.get(n) ? [...CSS.highlights.get(n)][0].toString() : null);
    return { ...(d ? JSON.parse(d) : {}), sentence: h('tts-sentence'), word: h('tts-word') };
  });

  // --- model warm-up (what opening the popup does), then time to first audio
  const tw = Date.now();
  await call({ type: 'host', payload: { type: 'warmup' } });
  while (!(await call({ type: 'host', payload: { type: 'env' } })).worker?.loaded) await sleep(200);
  console.log(`   model ready after ${Date.now() - tw} ms (cold start includes the one-time download)`);
  const t0 = Date.now();
  const res = await call({ type: 'extract', mode: 'page', tabId });
  check('extracts the article', res?.count === 10, `${res?.count} segments`);
  let s;
  while (!(s = await state()).sentence && Date.now() - t0 < 120000) await sleep(50);
  const ttfa = Date.now() - t0;
  check('first audio starts quickly (warm model)', ttfa < 1500, `${ttfa} ms`);

  // --- collect sentences & words while reading; switch tabs (background play) and change speed midway
  const sentences = new Set();
  const words = new Set();
  let switched = false;
  let speedChanged = false;
  let lastSid = -1;
  let rateSeen = 0;
  const deadline = Date.now() + 240000;
  while (Date.now() < deadline) {
    s = await state();
    if (s.sentence) sentences.add(s.sentence.trim());
    if (s.word) words.add(`${s.sid}:${s.word}`);
    if (s.sid !== undefined) lastSid = s.sid;
    if (s.rate) rateSeen = Math.max(rateSeen, s.rate);
    if (!switched && s.sid >= 2) {
      await ext.bringToFront(); // reading tab goes to the background
      switched = true;
    }
    if (!speedChanged && s.sid >= 4) {
      await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
      await page.bringToFront(); // back in view: word highlighting animates again
      speedChanged = true;
    }
    if (!skipPause && s.sid === 6 && !s.paused) break;
    if (s.sid === s.total - 1 && !s.sentence) break;
    await sleep(40);
  }
  const all = [...sentences].join(' ');
  check('title is read first', [...sentences][0]?.startsWith('Why reading aloud helps'), [...sentences][0]);
  check('nav, sidebar and footer are skipped', !/Subscribe|Related:|Copyright/.test(all));
  check('keeps playing while the tab is in the background', lastSid >= 4, `reached sentence ${lastSid + 1}`);
  check('speed change applies mid-reading (pitch-preserving rate > 1)', rateSeen > 1.6, `playback rate ${rateSeen.toFixed(2)}`);

  // --- pause for 45 s: offscreen document must survive silence
  if (!skipPause) {
    await call({ type: 'host', payload: { type: 'pause' } });
    await sleep(45000);
    const st = await status();
    check('host survives a 45 s pause', st.active && st.paused, JSON.stringify({ active: st.active, paused: st.paused }));
    await call({ type: 'host', payload: { type: 'resume' } });
    const end = Date.now() + 120000;
    while (Date.now() < end) {
      s = await state();
      if (s.word) words.add(`${s.sid}:${s.word}`);
      if (s.sid === s.total - 1 && !s.sentence) break;
      await sleep(40);
    }
    check('resumes and finishes', s.sid === s.total - 1, `sentence ${s.sid + 1}/${s.total}`);
  }

  const st = await status();
  const stats = (await page.evaluate(() => document.documentElement.dataset.ttsReader)) ?? '{}';
  console.log('content stats:', stats);
  check('word highlighting advances through the text', words.size >= 50, `${words.size} distinct word highlights`);

  // --- player: jump back to the highlight, and change the voice (the player is a closed shadow root:
  // DevTools' DOM domain can see inside it)
  {
    await page.bringToFront();
    const cdp = await page.createCDPSession();
    const inPlayer = async (selector) => {
      const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
      const shadows = [];
      const walk = (n) => { for (const s of n.shadowRoots ?? []) shadows.push(s); for (const c of n.children ?? []) walk(c); };
      walk(root);
      for (const s of shadows) {
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: s.nodeId, selector }).catch(() => ({ nodeId: 0 }));
        if (nodeId) return nodeId;
      }
      return 0;
    };
    const clickInPlayer = async (selector) => {
      const nodeId = await inPlayer(selector);
      const box = nodeId && (await cdp.send('DOM.getBoxModel', { nodeId }).catch(() => null));
      if (!box) return false;
      const q = box.model.content;
      await page.mouse.click((q[0] + q[4]) / 2, (q[1] + q[5]) / 2);
      return true;
    };
    await ext.evaluate(() => chrome.storage.local.remove('positions'));
    await setSettings({ engine, voice: 'af_heart', speed: 1 });
    await page.goto(`${base}/article`);
    await page.evaluate(() => (document.body.style.paddingBottom = '4000px'));
    await call({ type: 'extract', mode: 'page', tabId });
    await waitFor(async () => (await state()).sentence);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const shown = await waitFor(() => page.evaluate(() => document.documentElement.dataset.ttsLocate === 'true'), 5000);
    const clicked = shown && (await clickInPlayer('button[data-a="locate"]'));
    const back = clicked && (await waitFor(() => page.evaluate(() => document.documentElement.dataset.ttsLocate === 'false' && scrollY < 1500), 5000));
    check('player jumps back to the highlight', !!shown && !!back, `button shown ${!!shown}, clicked ${!!clicked}, back in view ${!!back}`);

    const opened = await clickInPlayer('button[data-a="voice"]');
    // The menu opens after asking the host what is speaking: wait for it.
    const select = opened && (await waitFor(() => inPlayer('.menu:not([hidden]) select'), 5000));
    if (select) {
      await cdp.send('DOM.focus', { nodeId: select });
      await page.keyboard.press('ArrowDown');
    }
    const voice = await waitFor(async () => { const v = (await ext.evaluate(async () => (await chrome.storage.sync.get('settings')).settings?.voice)); return v !== 'af_heart' && v; }, 5000);
    // Saving the setting isn't enough: the next sentences must be generated with the new voice.
    const spoken = voice && (await waitFor(async () => (await status()).voice === voice, 20000));
    check('player changes the voice, and the next sentences use it', !!voice && !!spoken,
      `menu ${select ? 'opened' : 'missing'}, voice now ${voice}, host speaking ${(await status()).voice}`);

    // Volume: the speaker button opens a slider; two steps down saves 90% and the button says so.
    const volOpened = await clickInPlayer('button[data-a="volume"]');
    const range = volOpened && (await waitFor(() => inPlayer('.vol:not([hidden]) input'), 5000));
    if (range) {
      await cdp.send('DOM.focus', { nodeId: range });
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
    }
    const volume = await waitFor(async () => { const v = await ext.evaluate(async () => (await chrome.storage.sync.get('settings')).settings?.volume); return v === 0.9 && v; }, 5000);
    const label = await (async () => { const id = await inPlayer('button[data-a="volume"]'); return id ? (await cdp.send('DOM.getAttributes', { nodeId: id })).attributes.join(' ') : ''; })();
    check('player volume slider saves the volume', volume === 0.9 && /Volume 90%/.test(label), `slider ${range ? 'opened' : 'missing'}, saved ${volume}, button "${label.match(/Volume \d+%/)?.[0]}"`);
    await page.keyboard.press('Escape');
    await setSettings({ engine, voice, speed: 1, volume: 1 });

    // Clicking three quarters along the seek bar continues reading from the sentence there.
    const seekNode = await inPlayer('.seek[aria-disabled="false"]');
    const seekBox = seekNode && (await cdp.send('DOM.getBoxModel', { nodeId: seekNode }).catch(() => null));
    const seekJump = ext.evaluate(() => new Promise((ok) => chrome.runtime.onMessage.addListener(function l(m) {
      if (m.target === 'host' && m.type === 'read') { chrome.runtime.onMessage.removeListener(l); ok({ startAt: m.startAt, total: m.segments.length }); }
    })));
    if (seekBox) {
      const q = seekBox.model.content;
      await page.mouse.click(q[0] + (q[2] - q[0]) * 0.75, (q[1] + q[5]) / 2);
    }
    const seeked = seekBox ? await Promise.race([seekJump, sleep(10000).then(() => null)]) : null;
    const seekAt = seeked && (await waitFor(async () => { const x = await state(); return x.sid === seeked.startAt && x; }, 10000));
    check('clicking the seek bar continues reading from that point',
      !!seeked && Math.abs(seeked.startAt - Math.floor(seeked.total * 0.75)) <= 1 && !!seekAt, JSON.stringify({ bar: !!seekBox, seeked }));

    // Dragging the grip moves the player (remembered for the site); double-clicking puts it back in the corner.
    const boxOf = async (selector) => {
      const id = await inPlayer(selector);
      const b = id && (await cdp.send('DOM.getBoxModel', { nodeId: id }).catch(() => null));
      return b && { x: b.model.content[0], y: b.model.content[1] };
    };
    await ext.evaluate(() => chrome.storage.local.remove('playerPos'));
    const before = await boxOf('.p');
    const grip = await boxOf('.grip');
    if (grip) {
      await page.mouse.move(grip.x + 5, grip.y + 10);
      await page.mouse.down();
      for (let k = 1; k <= 5; k++) await page.mouse.move(grip.x + 5 - 60 * k, grip.y + 10 - 60 * k);
      await page.mouse.up();
    }
    const after = await boxOf('.p');
    const saved = await waitFor(() => ext.evaluate(() => chrome.storage.local.get('playerPos').then((r) => r.playerPos?.localhost)), 3000);
    const flipped = await page.evaluate(() => [...document.documentElement.children].some((e) => e.shadowRoot === null && e.classList.contains('down')));
    if (grip) {
      const g2 = await boxOf('.grip');
      await page.mouse.click(g2.x + 5, g2.y + 10, { clickCount: 2 });
    }
    const home = await waitFor(async () => { const b = await boxOf('.p'); return b && Math.abs(b.x - before.x) < 2 && Math.abs(b.y - before.y) < 2 && b; }, 3000);
    const cleared = await waitFor(() => ext.evaluate(() => chrome.storage.local.get('playerPos').then((r) => !r.playerPos?.localhost)), 3000);
    // The layout button stands the player upright (a column, remembered for the site) and lays it flat again.
    const flatBox = await boxOf('.p');
    const orient = await clickInPlayer('button[data-a="orient"]');
    const upright = orient && (await waitFor(async () => { const id = await inPlayer('.p'); const b = id && (await cdp.send('DOM.getBoxModel', { nodeId: id }).catch(() => null)); return b && b.model.height > b.model.width * 3 && b.model; }, 3000));
    const savedUpright = await waitFor(() => ext.evaluate(() => chrome.storage.local.get('playerPos').then((r) => r.playerPos?.localhost?.vertical === true)), 3000);
    await clickInPlayer('button[data-a="orient"]');
    const flatAgain = await waitFor(async () => { const id = await inPlayer('.p'); const b = id && (await cdp.send('DOM.getBoxModel', { nodeId: id }).catch(() => null)); return b && b.model.width > b.model.height * 2 && b.model; }, 3000);
    const savedFlat = await waitFor(() => ext.evaluate(() => chrome.storage.local.get('playerPos').then((r) => !r.playerPos?.localhost)), 3000);
    check('the layout button stands the player upright and lays it flat again, remembered for the site',
      !!flatBox && !!upright && !!savedUpright && !!flatAgain && !!savedFlat,
      JSON.stringify({ upright: upright && [upright.width, upright.height], savedUpright: !!savedUpright, flatAgain: flatAgain && [flatAgain.width, flatAgain.height], savedFlat: !!savedFlat }));
    check('the player can be dragged by its grip, the spot is remembered, and double-click puts it back',
      !!before && !!after && before.x - after.x > 250 && before.y - after.y > 250 && !!saved && !!home && !!cleared,
      JSON.stringify({ before, after, saved, home: !!home, cleared: !!cleared, flipped }));
    await call({ type: 'host', payload: { type: 'stop' } });
    await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
  }

  // --- select text → a Read button appears next to it → only the selection is read
  {
    const cdp = await page.createCDPSession();
    const inShadow = async (selector) => {
      const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
      const shadows = [];
      const walk = (n) => { for (const s of n.shadowRoots ?? []) shadows.push(s); for (const c of n.children ?? []) walk(c); };
      walk(root);
      for (const s of shadows) {
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: s.nodeId, selector }).catch(() => ({ nodeId: 0 }));
        if (nodeId) return nodeId;
      }
      return 0;
    };
    const boxOf = async (nodeId) => (nodeId ? (await cdp.send('DOM.getBoxModel', { nodeId }).catch(() => null))?.model.content : null);
    const segsNext = () =>
      ext.evaluate(() => new Promise((ok) => chrome.runtime.onMessage.addListener(function l(m) {
        if (m.target === 'host' && m.type === 'read') { chrome.runtime.onMessage.removeListener(l); ok(m.segments.map((s) => s.text)); }
      })));
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2 });
    await page.goto(`${base}/article`);
    await page.bringToFront();
    // Triple-click selects the whole paragraph, like a user would.
    const para = await page.$('main .content p:nth-of-type(5)');
    await para.click({ count: 3 });
    const btn = await waitFor(async () => { const q = await boxOf(await inShadow('button[aria-label="Read the selection aloud"]')); return q && q[2] - q[0] > 0 && q; }, 3000);
    const sel1 = segsNext();
    if (btn) await page.mouse.click((btn[0] + btn[4]) / 2, (btn[1] + btn[5]) / 2);
    const picked = btn ? await Promise.race([sel1, sleep(10000).then(() => [])]) : [];
    check('selecting text shows a Read button that reads just the selection', !!btn && picked.length === 2 && picked[0].startsWith('Reading along also helps'), JSON.stringify(picked));
    await call({ type: 'host', payload: { type: 'stop' } });

    // The shortcut (extract mode 'auto') reads the selection when there is one.
    await para.click({ count: 3 });
    const sel2 = segsNext();
    await call({ type: 'extract', mode: 'auto', tabId });
    const viaKey = await Promise.race([sel2, sleep(10000).then(() => [])]);
    check('the shortcut reads the selection when text is selected', viaKey.length === 2 && viaKey[0].startsWith('Reading along also helps'), JSON.stringify(viaKey));
    await call({ type: 'host', payload: { type: 'stop' } });
    await page.evaluate(() => getSelection().removeAllRanges());

    // While reading, hovering a sentence shows a play button that continues from there.
    await ext.evaluate(() => chrome.storage.local.remove('positions'));
    await call({ type: 'extract', mode: 'page', tabId });
    await waitFor(async () => (await state()).sentence, 10000);
    const target = await page.$('main .content p:nth-of-type(4)');
    const tb = await target.boundingBox();
    await page.mouse.move(tb.x + 40, tb.y + 8);
    await page.mouse.move(tb.x + 60, tb.y + 10);
    const play = await waitFor(async () => { const q = await boxOf(await inShadow('button[aria-label="Read from here"]')); return q && q[2] - q[0] > 0 && q; }, 3000);
    const jump = ext.evaluate(() => new Promise((ok) => chrome.runtime.onMessage.addListener(function l(m) {
      if (m.target === 'host' && m.type === 'read') { chrome.runtime.onMessage.removeListener(l); ok({ startAt: m.startAt, text: m.segments[m.startAt]?.text }); }
    })));
    if (play) await page.mouse.click((play[0] + play[4]) / 2, (play[1] + play[5]) / 2);
    const jumped = play ? await Promise.race([jump, sleep(10000).then(() => null)]) : null;
    const paraText = await target.evaluate((p) => p.textContent.replace(/\s+/g, ' '));
    const nowAt = jumped && (await waitFor(async () => { const x = await state(); return x.sid === jumped.startAt && x; }, 10000));
    check('hovering a sentence while reading shows a play button that continues from there',
      !!play && jumped?.startAt > 0 && paraText.includes(jumped.text.slice(0, 30)) && !!nowAt, JSON.stringify({ play: !!play, jumped }));

    // The player's buttons show their shortcuts on hover.
    const titleOf = async (a) => {
      const id = await inShadow(`button[data-a="${a}"]`);
      const attrs = id ? (await cdp.send('DOM.getAttributes', { nodeId: id })).attributes : [];
      return attrs[attrs.indexOf('title') + 1] ?? '';
    };
    // The global keys come from the browser (a profile may have none set); stop always has its page key.
    const keys = Object.fromEntries((await ext.evaluate(() => chrome.commands.getAll())).map((c) => [c.name, c.shortcut]));
    const tipsNow = async () => ({ next: await titleOf('next'), stop: await titleOf('stop'), speed: await titleOf('speed') });
    const tips = await waitFor(async () => { const t = await tipsNow(); return /\(.+\)/.test(t.stop) && t; }, 5000);
    const nextOk = keys['next-sentence'] ? tips?.next === `Next sentence (${keys['next-sentence']})` : tips?.next === 'Next sentence';
    check('player buttons show their shortcuts on hover',
      !!tips && nextOk && /^Stop \((⌥⇧|Alt\+Shift\+)S\)$/.test(tips.stop) && /faster .+, slower .+\)$/.test(tips.speed),
      JSON.stringify({ tips: tips || (await tipsNow()), next: keys['next-sentence'] ?? null }));
    await call({ type: 'host', payload: { type: 'stop' } });
    await page.mouse.move(1, 1);
    await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
  }

  // --- stop on navigation
  await page.bringToFront();
  await call({ type: 'extract', mode: 'page', tabId });
  while (!(await state()).sentence) await sleep(50);
  await page.goto(`${base}/other`);
  await sleep(1500);
  const after = await status();
  check('stops when the reading tab navigates away', !after.active, JSON.stringify({ active: after.active }));

  // --- resume where you left off
  await page.goto(`${base}/article`);
  await page.bringToFront();
  await setSettings({ engine, voice: 'af_heart', speed: 2 });
  await call({ type: 'extract', mode: 'page', tabId });
  await waitFor(async () => (await state()).sid >= 3);
  await call({ type: 'host', payload: { type: 'stop' } });
  await sleep(500);
  const resumed = await call({ type: 'extract', mode: 'page', tabId });
  const firstSid = (await waitFor(async () => { const x = await state(); return x.sentence && x; }))?.sid;
  check('resumes where reading stopped', resumed?.startAt >= 3 && firstSid >= 3, `startAt ${resumed?.startAt}, first sentence ${firstSid + 1}`);

  // --- the "read from the beginning" shortcut, then the keys on a page being read
  const restarted = await call({ type: 'extract', mode: 'restart', tabId });
  await waitFor(async () => (await state()).sentence);
  check('the restart shortcut reads the page from the beginning', restarted?.ok && restarted.startAt === 0, JSON.stringify(restarted));
  const pageKey = async (code) => {
    await page.keyboard.down('Alt');
    await page.keyboard.down('Shift');
    await page.keyboard.press(code);
    await page.keyboard.up('Shift');
    await page.keyboard.up('Alt');
  };
  const speedNow = async () => (await ext.evaluate(() => chrome.storage.sync.get('settings'))).settings?.speed;
  await pageKey('Equal');
  const faster = await waitFor(async () => (await speedNow()) === 2.5, 3000);
  await pageKey('Minus');
  await pageKey('Minus');
  const slower = await waitFor(async () => (await speedNow()) === 1.75, 3000);

  // Space pauses and resumes only once it's turned on in the settings.
  const setSpace = (on) => ext.evaluate(async (v) => {
    const { settings } = await chrome.storage.sync.get('settings');
    await chrome.storage.sync.set({ settings: { ...settings, spacePause: v } });
  }, on);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Space');
  await sleep(800);
  const offStill = !(await status()).paused;
  await setSpace(true);
  await sleep(300);
  await page.keyboard.press('Space');
  const spacePaused = await waitFor(async () => (await status()).paused, 5000);
  await page.keyboard.press('Space');
  const spaceResumed = await waitFor(async () => { const s = await status(); return s.active && !s.paused; }, 5000);
  await setSpace(false);
  check('Space pauses and resumes once turned on (and is left alone when off)', offStill && !!spacePaused && !!spaceResumed, JSON.stringify({ offStill, spacePaused, spaceResumed }));
  await pageKey('KeyS');
  const keyStopped = await waitFor(async () => !(await status()).active, 5000);
  check('Alt+Shift keys on the page change the speed and stop reading', !!faster && !!slower && !!keyStopped, JSON.stringify({ faster, slower, keyStopped, speed: await speedNow() }));
  await call({ type: 'host', payload: { type: 'stop' } });

  /** The audio host's browser speech state (to see a stuck system voice). */
  const speech = async () => {
    const t = browser.targets().find((x) => x.url().includes('/host.html'));
    if (!t) return 'no host page';
    const cdp = await t.createCDPSession();
    const { result } = await cdp.send('Runtime.evaluate', {
      expression: 'JSON.stringify({ speaking: speechSynthesis.speaking, pending: speechSynthesis.pending, paused: speechSynthesis.paused, voices: speechSynthesis.getVoices().length })',
      returnByValue: true,
    });
    await cdp.detach();
    return result.value;
  };

  // --- lite mode: system voices with live word events
  await ext.evaluate(() => chrome.storage.local.remove('positions'));
  await setSettings({ engine: 'system', voice: 'af_heart', speed: 1.5 });
  const env = await call({ type: 'host', payload: { type: 'env' } });
  if (!env.host?.systemVoices) {
    console.log('⚠️  lite mode skipped: no system voices in this browser');
  } else {
    await page.goto(`${base}/article`);
    await page.bringToFront();
    await call({ type: 'extract', mode: 'page', tabId });
    const seenWords = new Set();
    let lite;
    const endLite = Date.now() + 40000;
    while (Date.now() < endLite) {
      lite = await state();
      if (lite.word) seenWords.add(`${lite.sid}:${lite.word}`);
      if (lite.sid >= 2 && seenWords.size >= 15) break;
      await sleep(30);
    }
    const st2 = await status();
    check('lite mode reads with system voices', st2.engine === 'system' && lite?.sid >= 1, `engine ${st2.engine}, sentence ${lite?.sid + 1}`);
    check('lite mode highlights words from boundary events', seenWords.size >= 10, `${seenWords.size} words`);
    await call({ type: 'host', payload: { type: 'stop' } });

    // --- the chosen Lite voice is the one that speaks (not the system default)
    const local = env.host.voices.filter((v) => / \| en[-_]/i.test(v) && !/online|default/.test(v)).map((v) => v.split(' | ')[0]);
    const wanted = local[Math.min(3, local.length - 1)];
    if (wanted) {
      await setSettings({ engine: 'system', voice: 'af_heart', speed: 1.5, systemVoice: wanted });
      await page.goto(`${base}/article`);
      await page.bringToFront();
      await call({ type: 'extract', mode: 'page', tabId });
      const vs = await waitFor(async () => { const x = await status(); return x.voice && x; }, 20000);
      check('lite mode uses the chosen system voice', vs?.voice === wanted, `chose "${wanted}", speaking "${vs?.voice}"`);
      await call({ type: 'host', payload: { type: 'stop' } });
    }

    // --- Auto on a GPU too slow for natural voices switches to Lite voices and remembers it.
    // This GPU is fast, so the test raises the bar (testSlowRealtime) instead.
    await ext.evaluate(() => chrome.storage.local.set({ testSlowRealtime: 100 }));
    await ext.evaluate(() => chrome.storage.local.remove(['gpuSlow', 'stSlow', 'positions']));
    await setSettings({ engine: 'auto', voice: 'af_heart', speed: 1.5 });
    await page.goto(`${base}/article`);
    await page.bringToFront();
    await call({ type: 'extract', mode: 'page', tabId });
    const slowSt = await waitFor(async () => { const x = await status(); return x.engine === 'piper' && x.sid != null && x; }, 240000);
    const flags = await ext.evaluate(async () => chrome.storage.local.get(['gpuSlow', 'stSlow']));
    check('Auto steps down Kokoro → Supertonic → Piper when each is too slow', !!slowSt && !!flags.gpuSlow?.realtime && !!flags.stSlow?.realtime,
      `engine ${slowSt?.engine} (${slowSt?.voice}); Kokoro measured ${flags.gpuSlow?.realtime}×, Supertonic ${flags.stSlow?.realtime}× real time`);
    await call({ type: 'host', payload: { type: 'stop' } });
    await ext.evaluate(() => chrome.storage.local.remove(['testSlowRealtime', 'gpuSlow', 'stSlow']));
  }
  await setSettings({ engine, voice: 'af_heart', speed: 2.5 });

  // --- Supertonic (CPU): reads with word highlighting, faster than real time
  {
    await ext.evaluate(() => chrome.storage.local.remove('positions'));
    await setSettings({ engine: 'supertonic', voice: 'af_heart', supertonicVoice: 'F1', speed: 1 });
    await page.goto(`${base}/article`);
    await page.bringToFront();
    await call({ type: 'extract', mode: 'page', tabId });
    const sw2 = new Set();
    const endS = Date.now() + 180000;
    while (Date.now() < endS) {
      const x = await state();
      if (x.word) sw2.add(`${x.sid}:${x.word}`);
      if (sw2.size >= 15) break;
      await sleep(40);
    }
    const ss = await status();
    const srt = ss?.stats?.genMs ? ss.stats.audioSec / (ss.stats.genMs / 1000) : 0;
    check('Supertonic reads with word highlighting', ss?.engine === 'supertonic' && sw2.size >= 15, `${sw2.size} words, voice ${ss?.voice}`);
    check('Supertonic runs faster than real time on the CPU', srt > 2, `${srt.toFixed(1)}× real time`);
    await call({ type: 'host', payload: { type: 'stop' } });
    await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
  }

  // --- Piper (CPU voices): reads with word highlighting, faster than real time
  {
    await ext.evaluate(() => chrome.storage.local.remove('positions'));
    await setSettings({ engine: 'piper', voice: 'af_heart', piperVoice: 'en_US-lessac-medium', speed: 1 });
    await page.goto(`${base}/article`);
    await page.bringToFront();
    await call({ type: 'extract', mode: 'page', tabId });
    const pw = new Set();
    let ps;
    const endP = Date.now() + 90000;
    while (Date.now() < endP) {
      const x = await state();
      if (x.word) pw.add(`${x.sid}:${x.word}`);
      if (pw.size >= 15) break;
      await sleep(40);
    }
    ps = await status();
    const rt = ps?.stats?.genMs ? ps.stats.audioSec / (ps.stats.genMs / 1000) : 0;
    check('Piper reads with word highlighting', ps?.engine === 'piper' && pw.size >= 15, `${pw.size} words, voice ${ps?.voice}`);
    check('Piper runs faster than real time on the CPU', rt > 2, `${rt.toFixed(1)}× real time`);
    await call({ type: 'host', payload: { type: 'stop' } });
    await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
  }

  // --- save as audio (Piper: quick on the CPU), with a pronunciation fix applied
  {
    const cdp = await browser.target().createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' }); // don't drop files in ~/Downloads
    await setSettings({ engine: 'piper', voice: 'af_heart', piperVoice: 'en_US-lessac-medium', speed: 1, pronunciations: [{ word: 'reading', say: 'reeding' }] });
    // Start with an empty saved-audio list (the profile is reused: the demo and screenshot tools save files too).
    await ext.evaluate(() => new Promise((res) => { const r = indexedDB.deleteDatabase('spokify-audio'); r.onsuccess = r.onerror = r.onblocked = res; }));
    await page.goto(`${base}/article`);
    await page.bringToFront();
    const r = await call({ type: 'saveAudio', mode: 'page', tabId });
    // The dialog is an extension page in an iframe on the page itself.
    const findDialog = () => page.frames().find((f) => f.url().includes('/audio-panel.html'));
    const dialog = await waitFor(async () => findDialog(), 10000);
    let saved = null;
    if (dialog) {
      await dialog
        .waitForFunction(() => { const s = document.getElementById('status'); return s.textContent.startsWith('Saved') || s.dataset.state === 'error'; }, { timeout: 180000 })
        .catch(() => {});
      saved = await dialog.evaluate(async () => {
        const status = document.getElementById('status').textContent;
        const a = document.getElementById('player');
        if (!a.getAttribute('src')) return { status };
        if (a.readyState < 1) await new Promise((res) => a.addEventListener('loadedmetadata', res, { once: true }));
        const head = [...new Uint8Array(await (await fetch(a.src)).arrayBuffer()).slice(0, 8)];
        const kind = String.fromCharCode(...head.slice(4, 8)) === 'ftyp' ? 'mp4' : head[0] === 0x1a && head[1] === 0x45 ? 'webm' : head.join(',');
        return { status, duration: Math.round(a.duration), kind, notes: document.getElementById('notes').textContent, download: !document.getElementById('download').hidden };
      });
      await dialog.click('#close').catch(() => {});
    }
    const closed = await waitFor(async () => !findDialog(), 3000);
    check('saves the page as an audio file, in a dialog on the page', r?.count === 10 && saved?.duration > 10 && ['mp4', 'webm'].includes(saved.kind) && saved.download && /pronunciation fixes/.test(saved.notes) && closed,
      JSON.stringify({ count: r?.count, ...saved, closed }));

    // The settings page lists it, with play / download / delete.
    const lib = await browser.newPage();
    await lib.goto(`chrome-extension://${extId}/options.html#saved`);
    const listed = await waitFor(() => lib.$$eval('#savedList tr', (rows) => rows.map((x) => x.textContent)), 5000);
    lib.on('dialog', (d) => d.accept());
    await lib.click('#savedList tr button:last-child').catch(() => {});
    const afterDelete = await waitFor(() => lib.$eval('#savedEmpty', (e) => !e.hidden), 5000);
    check('saved audio is listed on the settings page and can be deleted', listed?.length === 1 && /Test article/.test(listed[0]) && /Piper/.test(listed[0]) && !!afterDelete,
      JSON.stringify({ listed, afterDelete }));
    await lib.close();
    await cdp.detach();
    await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
  }

  // --- PDF viewer (PDF printed by Chrome from the test article)
  const pdfUrl = `${base}/doc.pdf`;
  const pdfPage = await browser.newPage();
  await pdfPage.goto(`chrome-extension://${extId}/pdf.html?file=${encodeURIComponent(pdfUrl)}&autoplay=1`);
  const pdfState = () => pdfPage.evaluate(() => {
    const d = document.documentElement.dataset.ttsReader;
    const h = (n) => (CSS.highlights.get(n) ? [...CSS.highlights.get(n)][0].toString() : null);
    return { ...(d ? JSON.parse(d) : {}), pages: document.querySelectorAll('.page').length, sentence: h('tts-sentence'), word: h('tts-word') };
  });
  const p1 = await waitFor(async () => { const x = await pdfState(); return x.sentence && x; }, 60000);
  check('PDF viewer renders and starts reading', !!p1 && p1.pages >= 1, p1 ? `${p1.pages} page(s), "${p1.sentence?.slice(0, 40)}…"` : 'no sentence');
  const pdfWords = new Set();
  const endPdf = Date.now() + 20000;
  while (Date.now() < endPdf && pdfWords.size < 15) {
    const x = await pdfState();
    if (x.word) pdfWords.add(`${x.sid}:${x.word}`);
    await sleep(40);
  }
  const pdfSentences = p1?.total ?? 0;
  check('PDF text joins lines into sentences', pdfSentences >= 8 && pdfSentences <= 14, `${pdfSentences} segments`);
  check('PDF word highlighting advances', pdfWords.size >= 10, `${pdfWords.size} words`);
  await call({ type: 'host', payload: { type: 'stop' } });

  // --- PDF: a sentence across a page break is read as one; page-number footers are skipped
  const segsOf = () =>
    ext.evaluate(() => new Promise((ok) => chrome.runtime.onMessage.addListener(function l(m) {
      if (m.target === 'host' && m.type === 'read') {
        chrome.runtime.onMessage.removeListener(l);
        ok(m.segments.map((s) => s.text));
      }
    })));
  const longSegs = segsOf();
  const longPage = await browser.newPage();
  await longPage.goto(`chrome-extension://${extId}/pdf.html?file=${encodeURIComponent(`${base}/long.pdf`)}&autoplay=1`);
  const ls = await Promise.race([longSegs, sleep(30000).then(() => [])]);
  const pageCount = await longPage.evaluate(() => document.querySelectorAll('.page').length);
  check('PDF sentence across a page break is read whole; page numbers skipped',
    // The sentence (longer than one chunk) may be cut at its comma, but never at the page break.
    pageCount >= 2 && ls.join(' ').includes(CROSS) && !ls.some((t) => /next page$/.test(t)) && !ls.some((t) => /\b\d+$/.test(t)),
    `${pageCount} pages: ${JSON.stringify(ls.map((t) => t.slice(0, 32)))}`);
  await call({ type: 'host', payload: { type: 'stop' } });
  await longPage.close();

  // --- Google Docs reader (local fixture in place of Google's export)
  const gdocPage = await browser.newPage();
  await gdocPage.goto(`chrome-extension://${extId}/docs.html?` + new URLSearchParams({ export: `${base}/gdoc`, title: 'Quarterly plan - Google Docs', autoplay: '1' }));
  const gdocState = () => gdocPage.evaluate(() => {
    const d = document.documentElement.dataset.ttsReader;
    const h = (n) => (CSS.highlights.get(n) ? [...CSS.highlights.get(n)][0].toString() : null);
    const doc = document.getElementById('doc');
    return { ...(d ? JSON.parse(d) : {}), text: doc.textContent, cls: doc.className, title: document.title, sentence: h('tts-sentence'), word: h('tts-word'), padding: getComputedStyle(doc).paddingLeft };
  });
  const g1 = await waitFor(async () => { const x = await gdocState(); return x.sentence && x; }, 60000);
  check('Google Docs reader renders the export and starts reading', !!g1 && g1.title === 'Quarterly plan' && g1.cls.includes('doc-content') && g1.padding === '96px', g1 ? `"${g1.sentence?.slice(0, 40)}…", padding ${g1.padding}` : 'no sentence');
  check('Google Docs comments and footnote markers are not read', !!g1 && !/Reviewer comment|\[a\]|\[1\]/.test(g1.text) && g1.text.includes('Docs draws text on a canvas') && g1.text.includes('Our team will ship') && g1.total === 8, g1 ? `${g1.total} segments` : '');
  const gdocWords = new Set();
  const endGdoc = Date.now() + 20000;
  while (Date.now() < endGdoc && gdocWords.size < 12) {
    const x = await gdocState();
    if (x.word) gdocWords.add(`${x.sid}:${x.word}`);
    await sleep(40);
  }
  check('Google Docs word highlighting advances', gdocWords.size >= 10, `${gdocWords.size} words`);
  await call({ type: 'host', payload: { type: 'stop' } });

  // --- a page of repeated entries is read from the first entry, not just the longest one
  {
    const relSegs = segsOf();
    await page.goto(`${base}/releases`);
    await page.bringToFront();
    await call({ type: 'extract', mode: 'page', tabId });
    const rs = await Promise.race([relSegs, sleep(30000).then(() => [])]);
    check('lists of entries (e.g. GitHub releases) are read from the first entry', rs[0] === 'Releases' && rs[1] === 'Version three' && rs.includes('Version one'), JSON.stringify(rs.slice(0, 3)));
    await call({ type: 'host', payload: { type: 'stop' } });
  }

  // --- a lesson in an iframe from another site (Google Skills): read the frame, highlight in it, read a selection in it
  {
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2 });
    const fSegs = segsOf();
    await page.goto(`${base}/framed`);
    await page.bringToFront();
    const lessonFrame = await waitFor(() => page.frames().find((f) => f.url().includes('/framed-lesson')), 10000);
    await lessonFrame.waitForSelector('#sel');
    await sleep(500); // the frame's content script starts at document_idle
    await call({ type: 'extract', mode: 'auto', tabId });
    const fs = await Promise.race([fSegs, sleep(30000).then(() => [])]);
    const lit = await waitFor(() => lessonFrame.evaluate(() => (CSS.highlights.get('tts-sentence') ? [...CSS.highlights.get('tts-sentence')][0].toString() : '')), 15000);
    const topLit = await page.evaluate(() => CSS.highlights.get('tts-sentence')?.size ?? 0);
    check('a lesson in a frame from another site is read and highlighted in the frame', fs[0] === 'Framed lesson title' && fs.length >= 5 && !fs.some((t) => /Dashboard|Privacy/.test(t)) && !!lit && !topLit,
      JSON.stringify({ first: fs.slice(0, 2), count: fs.length, lit, topLit }));
    await call({ type: 'host', payload: { type: 'stop' } });
    await sleep(500);

    const selSegs = segsOf();
    await lessonFrame.evaluate(() => {
      const r = document.createRange();
      r.selectNodeContents(document.getElementById('sel'));
      getSelection().removeAllRanges();
      getSelection().addRange(r);
    });
    await call({ type: 'extract', mode: 'auto', tabId });
    const ss = await Promise.race([selSegs, sleep(30000).then(() => [])]);
    check('text selected inside the frame is read', ss[0] === 'This second paragraph is the one the test selects.' && ss.length === 2, JSON.stringify(ss));
    await call({ type: 'host', payload: { type: 'stop' } });
    await lessonFrame.evaluate(() => getSelection().removeAllRanges());

    // Google Skills' lesson builder: every section is read, not just the tabs section with the most text.
    const eSegs = segsOf();
    await page.goto(`${base}/evolve`);
    await call({ type: 'extract', mode: 'page', tabId });
    const es = await Promise.race([eSegs, sleep(30000).then(() => [])]);
    const want = ['The evolve lesson opens', 'The first tab holds', 'The second tab explains', 'Front of the evolve card', 'The back of the evolve card', 'The closing section'];
    check('a lesson whose sections have ID classes is read whole, with tabs and class-named flip card backs',
      want.every((w) => es.some((t) => t.startsWith(w))), JSON.stringify(want.filter((w) => !es.some((t) => t.startsWith(w)))));
    const accTitles = ['Scenario comparison', 'Nuanced recommendation'].map((t) => es.filter((x) => x === t).length);
    check('an accordion title is read once (title bars that are not buttons, titles repeated inside the section)',
      accTitles.every((n) => n === 1) && es.indexOf('Examined both options with specific context.') === es.indexOf('Scenario comparison') + 1,
      JSON.stringify({ accTitles, around: es.filter((t) => /Scenario|Examined|Nuanced|Main advice/.test(t)) }));
    const codeAt = es.indexOf('Code example.');
    check('a code block is said as "Code example." in its place, not read out',
      codeAt > 0 && es[codeAt - 1].startsWith('The closing section') && es[codeAt + 1] === 'After the code, the lesson ends.' && !es.some((t) => /LlmAgent|instruction=/.test(t)),
      JSON.stringify(es.slice(Math.max(0, codeAt - 1), codeAt + 2)));
    // Pause (the default): after "Code example." reading pauses with the code highlighted; play goes on after it.
    await call({ type: 'host', payload: { type: 'jump', sid: codeAt - 1 } });
    const held = await waitFor(async () => { const st = await status(); return st.paused && st.sid === codeAt + 1 && st; }, 30000);
    await sleep(1500);
    const heldState = await state();
    check('reading pauses after "Code example." with the code still highlighted',
      !!held && /LlmAgent/.test(heldState.sentence ?? '') && (await status()).paused, JSON.stringify({ held: !!held, heldState, st: await status() }));
    await call({ type: 'host', payload: { type: 'toggle' } });
    const after = await waitFor(async () => /After the code/.test((await state()).sentence ?? ''), 15000);
    check('play goes on with the sentence after the code', !!after, JSON.stringify(await state()));
    await waitFor(async () => (await state()).word, 15000);
    await call({ type: 'host', payload: { type: 'stop' } });
    await sleep(500);
    // Read out: the code is read like other text.
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2, codeBlocks: 'read' });
    await sleep(300);
    const rSegs = segsOf();
    await call({ type: 'extract', mode: 'page', tabId });
    const rs = await Promise.race([rSegs, sleep(30000).then(() => [])]);
    check('with "Read the code out", code blocks are read', rs.some((t) => /LlmAgent/.test(t)) && !rs.includes('Code example.'), JSON.stringify(rs.slice(-3)));
    await waitFor(async () => (await state()).word, 15000); // stopping speech as it starts can leave Chrome's speech stuck
    await call({ type: 'host', payload: { type: 'stop' } });
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2 });
    await sleep(500);
  }

  // --- tabs that build only the open tab's panel: every tab is read, each after its name, and opened when reached
  {
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2 });
    const lSegs = segsOf();
    await page.goto(`${base}/lazy-tabs`);
    await page.bringToFront();
    await page.waitForSelector('#lt-panel-0');
    await call({ type: 'extract', mode: 'page', tabId });
    const ls = await Promise.race([lSegs, sleep(30000).then(() => [])]);
    const order = ['Era one: prompting', 'The first era panel says', 'Era two: assistance', 'The second era panel says', 'Era three: agents', 'The third era panel says', 'After the tabs']
      .map((w) => ls.findIndex((t) => t.startsWith(w)));
    check('tabs whose panels are built on opening are all read, each after its name (names once)',
      order.every((i, k) => i >= 0 && (k === 0 || i === order[k - 1] + 1)) && ls.filter((t) => t === 'Era two: assistance').length === 1, JSON.stringify(ls));
    const atThird = await waitFor(async () => /third era panel/.test((await state()).sentence ?? ''), 30000);
    const thirdOpen = await page.evaluate(() => document.getElementById('lt-2').getAttribute('aria-selected') === 'true');
    check('reading opens such a tab and highlights its panel when it gets there', !!atThird && thirdOpen, JSON.stringify({ state: await state(), thirdOpen }));
    await waitFor(async () => (await state()).word, 5000);
    await call({ type: 'host', payload: { type: 'stop' } });
    await sleep(500);
  }

  // --- markers on a picture whose pop-ups are built on click, and a CSS 3D flip card
  {
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2 });
    const hSegs = segsOf();
    await page.goto(`${base}/hotspots`);
    await page.bringToFront();
    await call({ type: 'extract', mode: 'page', tabId });
    const hs = await Promise.race([hSegs, sleep(30000).then(() => [])]);
    const order = ['Click each marker', 'Reason step', 'The reason pop-up says', 'Act step', 'The act pop-up says', 'Between the picture', 'The card front', 'The card back', 'After the card', 'Step one: kickoff', 'The kickoff step', 'Plan marker', 'The plan bubble says', 'Ship marker', 'The ship bubble says', 'The lesson ends']
      .map((w) => hs.findIndex((t) => t.startsWith(w)));
    check('markers on a picture are read: each pop-up, in order, in place of its marker',
      order.every((i, k) => i >= 0 && (k === 0 || i === order[k - 1] + 1)) && !hs.some((t) => /^\d$|Open hotspot|Close modal|Marker,/.test(t)), JSON.stringify(hs));
    const atAct = await waitFor(async () => /act pop-up/.test((await state()).sentence ?? ''), 30000);
    const actOpen = await page.evaluate(() => !!document.getElementById('ov-1') && !document.getElementById('ov-0'));
    check('reading opens a marker\'s pop-up and highlights it when it gets there', !!atAct && actOpen, JSON.stringify({ state: await state(), actOpen }));
    const atBack = await waitFor(async () => /card back/.test((await state()).sentence ?? ''), 30000);
    const flipped = await waitFor(() => page.evaluate(() => document.getElementById('card').classList.contains('flipped')), 3000);
    const popupClosed = await page.evaluate(() => !document.querySelector('#overlays [role=dialog]'));
    check('reading turns a CSS 3D flip card over at its back, and closes the pop-up it opened', !!atBack && !!flipped && popupClosed, JSON.stringify({ atBack: !!atBack, flipped, popupClosed }));
    const atStep = await waitFor(async () => /kickoff step locks/.test((await state()).sentence ?? ''), 30000);
    const stepOpen = await page.evaluate(() => document.getElementById('acc-step').shadowRoot.getElementById('h').getAttribute('aria-expanded') === 'true');
    check('an accordion built as a custom element is read (its title once, no icon name) and expanded when reached',
      !!atStep && stepOpen && hs.filter((t) => t === 'Step one: kickoff').length === 1 && !hs.some((t) => /keyboard_arrow/.test(t)), JSON.stringify({ atStep: !!atStep, stepOpen }));
    const atShip = await waitFor(async () => /ship bubble/.test((await state()).sentence ?? ''), 30000);
    const shipOpen = await page.evaluate(() => document.getElementById('bub-1').open && !document.getElementById('bub-0').open);
    check('a marker bubble whose text is aria-hidden until opened (Articulate Rise) is read after its title and opened when reached',
      !!atShip && shipOpen, JSON.stringify({ atShip: !!atShip, shipOpen }));
    await waitFor(async () => (await state()).word, 5000);
    await call({ type: 'host', payload: { type: 'stop' } });
    await sleep(500);
  }

  // --- a course overview: the description is read along with the badge text, not the buttons
  {
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2 });
    const oSegs = segsOf();
    await page.goto(`${base}/overview`);
    await page.bringToFront();
    await call({ type: 'extract', mode: 'page', tabId });
    const os = await Promise.race([oSegs, sleep(30000).then(() => [])]);
    await waitFor(async () => (await state()).word, 10000); // stopping speech as it starts can wedge Chrome's voices
    await call({ type: 'host', payload: { type: 'stop' } });
    const order = ['Agents course', 'Complete the Agents course', 'Skill badges validate', 'Ready for a challenge'].map((w) => os.findIndex((t) => t.startsWith(w)));
    check('a course overview reads its description as well as its badge text, and no custom-element buttons',
      order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])) && !os.some((t) => /^Start/.test(t)), JSON.stringify(os));
    await sleep(500);
  }

  // --- a lesson whose later sections have text only after a click: still read whole
  {
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2 });
    const qSegs = segsOf();
    await page.goto(`${base}/quiet-sections`);
    await page.bringToFront();
    await call({ type: 'extract', mode: 'page', tabId });
    const qs = await Promise.race([qSegs, sleep(30000).then(() => [])]);
    await waitFor(async () => (await state()).word, 10000); // stopping speech as it starts can wedge Chrome's voices
    await call({ type: 'host', payload: { type: 'stop' } });
    const order = ['Skills course', 'Imagine a new employee', 'Agent skills turn', 'Transcript', 'The transcript says', 'Course outline', 'Module one', 'Module one explores', 'Module two', 'Module two builds']
      .map((w) => qs.findIndex((t) => t.startsWith(w)));
    check('a lesson is read whole when its later sections show text only on click (transcript, markers)',
      order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])), JSON.stringify(qs));
    await sleep(500);
  }

  // --- e-learning style page: headings read, hidden accordion text skipped, inner panel scrolls along
  {
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2 });
    const cSegs = segsOf();
    await page.goto(`${base}/course`);
    await page.bringToFront();
    await call({ type: 'extract', mode: 'page', tabId });
    const cs = await Promise.race([cSegs, sleep(30000).then(() => [])]);
    check('lesson pages read every block (deep tab panels too) and skip hidden and screen-reader-only text',
      cs[0] === 'Introduction to agents' && cs.filter((t) => t === 'Introduction to agents').length === 1 && cs.includes('Key takeaway') && cs.includes('Agents versus chatbots') && !cs.some((t) => /Speaker|opens in a new tab|Hidden tab/.test(t))
        && cs.some((t) => /like Agent Designer and visual/.test(t)),
      JSON.stringify(cs));
    const accOrder = ['Usage limits', 'The usage limits section explains quotas.'].map((t) => cs.indexOf(t));
    check('collapsed sections are read, each after its title', accOrder[0] >= 0 && accOrder[1] === accOrder[0] + 1, JSON.stringify(accOrder));
    const tabOrder = ['Overview', 'The overview tab says what agents do.', 'Pricing', 'The pricing tab explains what agents cost to run.'].map((t) => cs.indexOf(t));
    check('closed tabs are read, each after its tab name', tabOrder.every((i, k) => i >= 0 && (k === 0 || i === tabOrder[k - 1] + 1)), JSON.stringify(tabOrder));
    const scrolled = await waitFor(() => page.evaluate(() => document.getElementById('scroller').scrollTop > 500), 20000);
    check('auto-scroll follows text inside a scrolling panel', !!scrolled,
      `panel scrollTop ${await page.evaluate(() => Math.round(document.getElementById('scroller').scrollTop))}; reading ${JSON.stringify(await state())}; host ${JSON.stringify(await call({ type: 'host', payload: { type: 'status' } }).catch((e) => String(e)))}; speech ${await speech().catch((e) => String(e))}`);
    const atPricing = await waitFor(async () => /pricing tab explains/.test((await state()).sentence ?? ''), 60000);
    const shown = await page.evaluate(() => ({ selected: document.getElementById('tab-b').getAttribute('aria-selected'), visible: document.getElementById('panel-b').checkVisibility(), other: document.getElementById('panel-a').hidden }));
    check('reading switches to a closed tab when it gets there', !!atPricing && shown.selected === 'true' && shown.visible && shown.other, JSON.stringify({ atPricing: !!atPricing, ...shown }));
    const cardOrder = ['Card one asks which tool to use.', 'Card one answers with the right tool.', 'Card two asks which tool to use.', 'Card two answers with the right tool.'].map((t) => cs.indexOf(t));
    check('flip cards are read front then back, every card in a stack', cardOrder.every((i, k) => i >= 0 && (k === 0 || i === cardOrder[k - 1] + 1)) && !cs.includes('Click to flip'), JSON.stringify(cardOrder));
    const atAcc = await waitFor(async () => /usage limits section/.test((await state()).sentence ?? ''), 30000);
    const accOpen = await page.evaluate(() => document.getElementById('acc-btn').getAttribute('aria-expanded') === 'true' && document.getElementById('acc-1').checkVisibility());
    check('reading expands a collapsed section when it gets there', !!atAcc && accOpen, JSON.stringify({ atAcc: !!atAcc, accOpen }));
    check('hidden carousel slides are read in order', cs.indexOf('Step two is to connect the tools.') === cs.indexOf('Step one is to plan the task.') + 1, JSON.stringify(cs.filter((t) => /^Step/.test(t))));
    const atStep2 = await waitFor(async () => /Step two/.test((await state()).sentence ?? ''), 30000);
    const slideShown = await waitFor(() => page.evaluate(() => !document.querySelectorAll('[aria-roledescription=slide]')[1].hidden), 3000);
    check('reading moves the carousel to a hidden slide when it gets there', !!atStep2 && !!slideShown, JSON.stringify({ atStep2: !!atStep2, slideShown: !!slideShown }));
    const atBack2 = await waitFor(async () => /Card two answers/.test((await state()).sentence ?? ''), 30000);
    const flipped = await waitFor(() => page.evaluate(() => {
      const s2 = document.querySelectorAll('.cards > [aria-roledescription=slide]')[1];
      return !s2.hidden && !s2.querySelector('[aria-label="Back of card"]').inert;
    }), 3000);
    check('reading moves to the next card and turns it over', !!atBack2 && !!flipped, JSON.stringify({ atBack2: !!atBack2, flipped: !!flipped }));
    // Word highlights stay on whole words after collapsed double spaces.
    await waitFor(async () => /^Agents\s+plan/.test((await state()).sentence ?? ''), 30000);
    const words = new Set();
    for (const end = Date.now() + 8000; Date.now() < end && /^Agents\s+plan/.test((await state()).sentence ?? '');) {
      const w = (await state()).word;
      if (w) words.add(w);
      await sleep(30);
    }
    const bad = [...words].filter((w) => !/^[\p{L}\p{N}][\p{L}\p{N},.]*$/u.test(w) || !'Agents plan, use tools, and carry a task through to the end, within the limits you set.'.split(' ').includes(w.replace(/[,.]$/, '')) && !'Agents plan, use tools, and carry a task through to the end, within the limits you set.'.includes(w));
    check('word highlights stay on whole words after double spaces', words.size >= 5 && !bad.length, JSON.stringify({ words: [...words], bad }));
    await call({ type: 'host', payload: { type: 'stop' } });
    await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
  }

  // --- lazy-loaded blocks: reading carries on into text the page adds while (and after) it's read
  {
    await setSettings({ engine: 'system', voice: 'af_heart', speed: 2 });
    await page.goto(`${base}/lazy`);
    await page.bringToFront();
    const first = await call({ type: 'extract', mode: 'page', tabId });
    const t3 = await waitFor(async () => /third paragraph loaded/.test((await state()).sentence ?? ''), 40000);
    const t4 = await waitFor(async () => /last paragraph loaded/.test((await state()).sentence ?? ''), 40000);
    check('keeps reading text the page loads while it is read (and after scrolling on)', first?.count === 3 && !!t3 && !!t4, JSON.stringify({ count: first?.count, third: !!t3, last: !!t4 }));
    await call({ type: 'host', payload: { type: 'stop' } });
    await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
  }

  // --- AI summaries. The test browser has no on-device model, so first check the message, then
  // stand in a fake Summarizer in the content script's world (the API shape Chrome and Edge share).
  {
    await setSettings({ engine, voice: 'af_heart', speed: 2 });
    await page.goto(`${base}/article`);
    await page.bringToFront();
    const summary = () => page.evaluate(() => JSON.parse(document.documentElement.dataset.ttsSummary ?? '{}'));
    await call({ type: 'summarize', mode: 'page', tabId });
    const none = await waitFor(async () => (await summary()).state, 10000);
    check('summaries explain when the browser has no AI model', none === 'unavailable' || none === 'unsupported', none);

    const fake = (quota) =>
      ext.evaluate(
        (tabId, quota) =>
          chrome.scripting.executeScript({
            target: { tabId },
            args: [quota],
            func: (quota) => {
              const calls = (globalThis.__sumCalls = []);
              const model = (o) => ({
                inputQuota: quota,
                measureInputUsage: async (t) => Math.ceil(t.length / 4),
                summarize: async (t) => (calls.push(['part', t.length]), 'Part summary.'),
                async *summarizeStreaming(t) {
                  calls.push(['final', o.type, o.length, t.length]);
                  yield '* Reading aloud helps ';
                  yield 'you focus.\n* Spokify reads **whole** pages.';
                },
                destroy() {},
              });
              Object.defineProperty(globalThis, 'Summarizer', {
                configurable: true,
                writable: true,
                value: { availability: async () => 'available', create: async (o) => model(o) },
              });
            },
          }),
        tabId,
        quota,
      );
    const calls = () => ext.evaluate(async (tabId) => (await chrome.scripting.executeScript({ target: { tabId }, func: () => globalThis.__sumCalls }))[0].result, tabId);

    await fake(4000);
    await call({ type: 'summarize', mode: 'page', tabId });
    const done = await waitFor(async () => ((await summary()).state === 'done' ? await summary() : null), 10000);
    const c1 = await calls();
    check('summarizes the page in one go when it fits', done?.text.includes('helps you focus') && c1.length === 1 && c1[0][0] === 'final' && c1[0][1] === 'key-points',
      JSON.stringify({ state: done?.state, calls: c1 }));

    // Read aloud: the panel's first footer button.
    const rect = await page.evaluate(() => {
      const host = [...document.documentElement.children].find((e) => e.style.top === '16px' && e.style.right === '16px');
      const r = host?.getBoundingClientRect();
      return r && { x: r.left + 50, y: r.bottom - 26 };
    });
    if (rect) await page.mouse.click(rect.x, rect.y);
    const spoken = await waitFor(async () => (await state()).sentence, 15000);
    check('reads the summary aloud from the panel', spoken === 'Reading aloud helps you focus.', JSON.stringify(spoken));
    await call({ type: 'host', payload: { type: 'stop' } });

    await fake(60); // a tiny limit: the page is summarized part by part, then the parts together
    await call({ type: 'summarize', mode: 'page', tabId });
    await waitFor(async () => (await summary()).state === 'done', 10000);
    const c2 = await calls();
    const parts = c2.filter((c) => c[0] === 'part').length;
    check('summarizes a long page part by part', parts >= 2 && c2.at(-1)[0] === 'final', `${parts} parts, then ${c2.at(-1)?.[0]}`);
    await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
  }

  // --- settings page
  {
    const opt = await browser.newPage();
    await opt.goto(`chrome-extension://${extId}/options.html#summaries`);
    const ai = await waitFor(() => opt.$eval('#aiStatus', (e) => (e.dataset.state ? e.textContent : '')), 20000); // Opera waits up to 15 s for its Web AI to start
    const shortcuts = await opt.$$eval('#shortcutList tr', (rows) => rows.length);
    const pageKeys = await opt.$$eval('#pageKeyList tr', (rows) => rows.length);
    await opt.select('#summaryLength', 'short');
    const saved = await waitFor(async () => (await ext.evaluate(() => chrome.storage.sync.get('settings'))).settings?.summaryLength === 'short', 5000);
    check('settings page shows the AI status and shortcuts, and saves changes', !!ai && shortcuts >= 11 && pageKeys === 5 && !!saved,
      `${shortcuts} shortcuts, ${pageKeys} page keys, AI: "${ai?.slice(0, 50)}…"`);

    // Highlight colors: a ready-made combo, then a custom color, reach an open page at once.
    const pageCss = () => page.evaluate(() => document.querySelector('style[data-spokify="highlight"]')?.textContent ?? '');
    await opt.click('.swatch[data-id="sky"]');
    const skySaved = await waitFor(async () => (await ext.evaluate(() => chrome.storage.sync.get('settings'))).settings?.highlight === 'sky', 5000);
    const skyOnPage = await waitFor(async () => (await pageCss()).includes('rgba(30, 136, 229, 0.85)'), 5000);
    await opt.evaluate(() => {
      const input = document.getElementById('hlWord');
      input.value = '#123456';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const customOnPage = await waitFor(async () => (await pageCss()).includes('rgba(18, 52, 86, 0.85)'), 5000);
    const customShown = await opt.evaluate(() => !document.getElementById('hlCustom').hidden && document.querySelector('.swatch[data-id="custom"]').getAttribute('aria-checked') === 'true');
    check('highlight colors: a ready-made combo and a custom color apply to an open page', !!skySaved && !!skyOnPage && !!customOnPage && customShown,
      JSON.stringify({ skySaved, skyOnPage, customOnPage, customShown, css: (await pageCss()).slice(0, 90) }));
    await opt.click('.swatch[data-id="amber"]');
    await waitFor(async () => (await pageCss()).includes('rgba(255, 179, 0, 0.85)'), 5000);
    await opt.close();

    // Opened from the right-click menu with the selected word: type how to say it, Add.
    const fixPage = await browser.newPage();
    await fixPage.goto(`chrome-extension://${extId}/options.html?fix=GCP#pronunciation`);
    await fixPage.waitForFunction(() => document.getElementById('fixWord').value === 'GCP', { timeout: 5000 }).catch(() => {});
    await fixPage.type('#fixSay', 'G C P');
    await fixPage.click('#fixForm button[type=submit]');
    const fixes = await waitFor(async () => (await ext.evaluate(() => chrome.storage.sync.get('settings'))).settings?.pronunciations?.length && (await ext.evaluate(() => chrome.storage.sync.get('settings'))).settings.pronunciations, 5000);
    const rows = await fixPage.$$eval('#fixList tr', (r) => r.map((x) => x.textContent));
    check('settings page adds a pronunciation fix from the right-click menu', fixes?.length === 1 && fixes[0].word === 'GCP' && fixes[0].say === 'G C P' && rows.length === 1,
      JSON.stringify({ fixes, rows }));
    await fixPage.close();
    await setSettings({ engine, voice: 'af_heart', speed: 2.5 });
  }

  // --- welcome page
  const welcome = await browser.newPage();
  await welcome.goto(`chrome-extension://${extId}/welcome.html`);
  const wText = await waitFor(() => welcome.$eval('#engineText', (e) => (e.textContent.includes('Checking') ? '' : e.textContent)), 10000);
  const voiceCount = await welcome.$eval('#voice', (e) => e.options.length);
  check('welcome page detects the engine and lists voices', !!wText && voiceCount > 5, `${voiceCount} voices`);

  // --- voice quality: the default engine must sound like the CPU reference (catches garbled output,
  // e.g. WebGPU fp16, which is fast and well-timed but unintelligible).
  const rendered = await welcome.evaluate(async () => {
    const text = 'Hi! I can read any web page or PDF to you, and highlight each word as I go.';
    const w = new Worker(new URL('worker.js', location.href), { type: 'module' });
    let n = 0;
    const call = (method, params) =>
      new Promise((ok, no) => {
        const id = ++n;
        const h = ({ data }) => {
          if (data.id !== id) return;
          w.removeEventListener('message', h);
          data.error ? no(new Error(data.error)) : ok(data.result);
        };
        w.addEventListener('message', h);
        w.postMessage({ id, method, params });
      });
    const out = {};
    for (const engine of ['auto', 'wasm-q8']) {
      const r = await call('generate', { text, words: [], voice: 'af_heart', speed: 1, engine });
      out[engine] = { engine: r.engine, samples: Array.from(r.samples) };
    }
    w.terminate();
    return out;
  });
  const similarity = spectralSimilarity(rendered.auto.samples, rendered['wasm-q8'].samples);
  check(`default voice (${rendered.auto.engine}) matches the CPU reference`, similarity > 0.6, `spectral similarity ${similarity.toFixed(2)}`);

  const r = await call({ type: 'host', payload: { type: 'env' } });
  console.log('engine:', JSON.stringify(r.worker?.loaded), 'last session stats:', JSON.stringify(st.stats));
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
