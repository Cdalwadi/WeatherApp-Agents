import { useEffect, useState, type ReactNode } from "react";
import { hashParts } from "../format";

interface Topic { id: string; label: string; body: ReactNode }

const Tip = ({ children }: { children: ReactNode }) => <p className="hint">{children}</p>;
const Watch = ({ children }: { children: ReactNode }) => <p className="warn">{children}</p>;

const TOPICS: Topic[] = [
  {
    id: "start", label: "Start here",
    body: (
      <>
        <h3>What this is</h3>
        <p>
          A small set of AI agents that <strong>draft</strong> marketing posts for WeatherPoint on TikTok, Instagram and Reddit. You read each draft, edit it,
          and post it yourself. Nothing here can post, comment, follow or message anyone: no social account is connected and no social password is stored.
        </p>
        <h3>The loop</h3>
        <ol>
          <li><strong>An agent runs</strong>, on a schedule or when you press <em>Run now</em>, and saves drafts.</li>
          <li>Open the <a href="#inbox">Inbox</a> and read a draft. If the orange <em>Claims check</em> box appears, fix what it says.</li>
          <li><strong>Edit and save</strong>, then <em>Approve</em> to mark it ready.</li>
          <li><strong>Post it yourself</strong> in the app, then paste the post's link and press <em>Mark posted</em>.</li>
        </ol>
        <h3>First-time checklist</h3>
        <ol>
          <li>Save a working Claude API key in <a href="#settings">Settings</a>. Agents cannot run without one.</li>
          <li>Set the monthly cap and see the kill switch on <a href="#spend">Spend</a> (the cap starts at $10).</li>
          <li>Try an agent with <em>Run now</em> on <a href="#agents">Agents</a> and read the result in the Inbox.</li>
          <li>For Reddit, fill in the <a href="#subreddits">Subreddits</a> page before anything else (see the Reddit tab).</li>
          <li>Switch an agent <em>on</em> only when you want it to run by itself on its schedule. Every agent starts off.</li>
        </ol>
        <h3>The rules every draft follows</h3>
        <ul>
          <li>Only claims backed by <code>product-facts.md</code> and <code>brand/claims.md</code>: no "instant" or "real-time", no safety promises, no "AI", no competitor names, no rankings or invented numbers.</li>
          <li>Nothing from the "not shipped / unconfirmed" list, and no prices or free-versus-Pro details until you have checked the live App Store listing.</li>
          <li>If a draft mentions the app on Reddit, it says you made it.</li>
        </ul>
        <Tip>The agents' prompts and the brand files are files in the project's git repository. The pages in this app change settings (on/off, schedule, budget, limits), not the prompts.</Tip>
      </>
    ),
  },
  {
    id: "inbox", label: "Inbox & approving",
    body: (
      <>
        <h3>What it is</h3>
        <p>Every draft any agent makes lands here. The tabs at the top filter by status: <em>draft</em> (new), <em>approved</em>, <em>posted</em> and <em>rejected</em>.</p>
        <h3>How to use it</h3>
        <ol>
          <li>Pick a draft on the left. The editor shows the whole draft: a checklist (<code>needs_before_posting</code>), hook options, the timed script or the reply text, the caption and a claims check.</li>
          <li>Read the orange <strong>Claims check</strong> box if there is one. It means a pattern scan or a second AI pass found something that breaks the brand rules. Edit the text, press <em>Save edits</em>, and the check runs again.</li>
          <li>Do everything in <code>needs_before_posting</code> yourself: confirm the app screens it names, swap in the real App Store link, check the price or trial only against the live listing.</li>
          <li><em>Approve</em> when it is ready, or <em>Reject</em> if it is not worth posting. You can move a draft back to <em>draft</em> at any time.</li>
          <li>Post it yourself. Then paste the link of your post and press <em>Mark posted</em>.</li>
        </ol>
        <h3>The buttons</h3>
        <ul>
          <li><strong>Save edits</strong>: saves your changes and re-runs the claims check. Approve and Reject are greyed out while you have unsaved edits.</li>
          <li><strong>Copy</strong>: copies the whole draft. <strong>Copy reply only</strong> (Reddit drafts): copies just the text under <code>## Reply</code>.</li>
          <li><strong>Open thread and copy reply</strong> (Reddit drafts): opens the Reddit thread in a new tab and copies the reply in one click.</li>
          <li><strong>Approve / Reject / Back to draft</strong>: only change the draft's status label.</li>
          <li><strong>Mark posted</strong>: needs a link starting with <code>https://</code>. It stores the link and the time.</li>
        </ul>
        <Watch>Approving does not post, schedule or send anything. It is a label that tells you what is ready; no agent reads it yet.</Watch>
        <Tip>Every draft has its own link, such as <code>#inbox/&lt;draft id&gt;</code>. The Overview and Runs pages link straight to drafts.</Tip>
      </>
    ),
  },
  {
    id: "video-script", label: "video-script",
    body: (
      <>
        <h3>What it does</h3>
        <p>Writes short vertical-video scripts (15 to 30 seconds) for TikTok and Instagram Reels. Each script is something you can film in one take of screen recording plus a voiceover or captions.</p>
        <h3>What you get in each draft</h3>
        <ul>
          <li>Three different hook options (the first 1.5 seconds), each under 12 words.</li>
          <li>A timed script with the spoken lines and on-screen text second by second.</li>
          <li>A shot list: which app screen to record, which taps, which demo location to simulate.</li>
          <li>A caption under 150 characters, 3 to 5 hashtags and a call to action ("Link in bio").</li>
          <li>A claims check table, and a <code>needs_before_posting</code> checklist.</li>
        </ul>
        <h3>How to run it</h3>
        <ol>
          <li>Go to <a href="#agents">Agents</a>. Under <em>video-script</em>, set <em>Drafts per run</em> (default 3) and <em>Platform</em> (both, tiktok or reels).</li>
          <li>Optionally fill <em>For this run only: a feature</em> (for example <code>route-weather</code>) or <em>a timely angle</em> (for example "a cold snap this weekend"). These apply to this run only.</li>
          <li>Press <em>Run now</em>. It takes about a minute; then open the <a href="#inbox">Inbox</a>.</li>
        </ol>
        <h3>On a schedule</h3>
        <p>Switch it on and it runs Monday and Thursday at 2 PM Eastern. A run costs roughly 7 cents; the monthly budget is $3.</p>
        <h3>After a draft is ready</h3>
        <ol>
          <li>Fix anything the claims check flagged and read the hook options; pick one.</li>
          <li>Open the app on a demo location (not your home), record the shot list, and add the captions.</li>
          <li>Complete every item in <code>needs_before_posting</code>, then post it and mark it posted.</li>
        </ol>
        <Tip>Use <em>Extra instructions</em> on the Agents page for steering that lasts, such as "focus on wind alerts this week".</Tip>
      </>
    ),
  },
  {
    id: "weather-moment", label: "weather-moment",
    body: (
      <>
        <h3>What it does</h3>
        <p>
          Writes <strong>one</strong> timely post when the weather itself gives people a reason to care that day, such as a widespread wind, cold, heat, fog or air-quality event, and links it to one real WeatherPoint feature that helps with it.
        </p>
        <h3>How it decides</h3>
        <ol>
          <li>Every morning (8 AM Eastern, when switched on) it checks the free National Weather Service list of active alerts.</li>
          <li>It counts only the allowed kinds: wind, wind chill, extreme cold, freeze, frost, heat, air quality, dense fog and winter weather advisories. <strong>Tornado, flash flood, hurricane and similar warnings are left out on purpose</strong>: a post must never ride on a life-threatening event.</li>
          <li>If fewer than 8 qualifying alerts are active, <strong>the run is skipped and costs nothing</strong>. You will see it on the Runs page as "skipped".</li>
          <li>On an active day the AI writes one draft (a short video script or an Instagram caption) using only the event names and rough scale from that list.</li>
        </ol>
        <h3>How to use it</h3>
        <ol>
          <li>Switch it on in <a href="#agents">Agents</a>, or press <em>Run now</em> to try it. On a quiet day, Run now is also skipped and tells you so.</li>
          <li>When a draft appears, check on the National Weather Service site that the alert is still active and that your audience is in the affected area. That is in the draft's checklist.</li>
          <li>Post it quickly; these posts are only good for that day.</li>
        </ol>
        <Watch>The tone is "here is a handy setting for a day like this", never a warning and never a promise of safety. If you edit a draft, keep it that way.</Watch>
        <Tip>It budgets $2 a month, and most days it costs nothing.</Tip>
      </>
    ),
  },
  {
    id: "reddit", label: "Reddit replies",
    body: (
      <>
        <h3>What it does</h3>
        <p>
          The <em>reddit-reply</em> agent drafts a helpful reply to a Reddit thread you choose, <strong>for you to post from your own account</strong>. The system never reads Reddit, never logs in to it and never posts. You bring the thread; the agent decides whether a reply would help and writes it.
        </p>
        <h3>Step 1: set up the subreddits (once)</h3>
        <ol>
          <li>Open <a href="#subreddits">Subreddits</a> and add each subreddit you want replies for (for example <code>weather</code>). A thread in a subreddit that is not on the list is skipped.</li>
          <li>Read that subreddit's own rules and sidebar yourself. The page has an <em>Open its rules on Reddit</em> link.</li>
          <li>Set <em>Mention WeatherPoint</em> to what the rules allow: never, only if the thread asks for an app, or if it truly fits. Tick <em>Links are allowed</em> only if the rules allow a link in a comment.</li>
          <li>Press <em>I read the rules today</em>, then <em>Save list</em>.</li>
        </ol>
        <Watch>
          Until you press <em>I read the rules today</em>, and again 90 days after, the system treats that subreddit as "do not mention the app, no links". Only set the date after you have actually read the rules.
        </Watch>
        <h3>Step 2: add a thread</h3>
        <ol>
          <li>Find a thread yourself, for example someone asking for a weather app, or complaining about missing wind alerts. The agent cannot search Reddit.</li>
          <li>On <a href="#threads">Threads</a>, paste the thread's link and the post text (and any comment worth answering). Press <em>Add thread</em>. Usernames are removed from what you paste, and threads are deleted after 30 days.</li>
          <li>Press <em>Draft replies now</em>, or wait for the daily 10 AM Eastern run if the agent is switched on.</li>
        </ol>
        <h3>Step 3: review and post</h3>
        <ol>
          <li>The thread moves to <em>drafted</em> or <em>skipped</em>. A skip shows the agent's reason (already answered, an emergency, not helpful).</li>
          <li>Open the draft in the <a href="#inbox">Inbox</a>. The text to post is under <code>## Reply</code>; nothing else is posted.</li>
          <li>Press <strong>Open thread and copy reply</strong>. Check the thread is still open and the question is still unanswered, check the subreddit's rules once more, then paste, edit if you like, and post it yourself.</li>
          <li>Paste the link of your comment in the Inbox and press <em>Mark posted</em>.</li>
        </ol>
        <h3>What the agent and the checks enforce</h3>
        <ul>
          <li>Answer the question first; mention WeatherPoint only if the subreddit allows it and it genuinely helps; if it does, say that you made it.</li>
          <li>No links where the subreddit's rules do not allow them; no usernames, emoji or hashtags; under about 220 words. A draft that breaks one of these gets the orange flag.</li>
          <li>Limits: up to 5 threads a run, 3 drafts a day, one thread per subreddit per day. A thread nobody drafted for in 7 days is skipped.</li>
          <li>It skips threads about emergencies, disasters, injuries, medical questions, politics or children.</li>
        </ul>
        <h3>Things to remember</h3>
        <ul>
          <li>Post only from your own account. Never from a second account, never pretending to be an unrelated user, never asking friends to upvote.</li>
          <li>Replies from a brand-new account with no history get removed. Spend time answering questions for real first.</li>
          <li>If a thread was skipped wrongly, use <em>Put back in the queue</em> on the Threads page. <em>Dismiss</em> removes one you do not want.</li>
        </ul>
      </>
    ),
  },
  {
    id: "agents", label: "Agents & schedules",
    body: (
      <>
        <h3>What this page controls</h3>
        <p>Each agent has a card on <a href="#agents">Agents</a>. These are the settings you can change without touching code.</p>
        <ul>
          <li><strong>On / Off</strong>: turns its automatic schedule on or off (this switches an EventBridge schedule in AWS). <em>Run now</em> works either way.</li>
          <li><strong>Schedule</strong>: when it runs by itself, in the time zone shown on the card (Eastern). The format is <code>cron(minute hour day-of-month month day-of-week year)</code>. For example <code>cron(0 14 ? * MON,THU *)</code> is 2 PM on Mondays and Thursdays, and <code>cron(0 8 * * ? *)</code> is 8 AM every day. <code>rate(12 hours)</code> also works.</li>
          <li><strong>Model</strong>: which Claude model writes the drafts. Cheaper models cost less but write less well; the default is a good balance.</li>
          <li><strong>Monthly budget</strong>: the most this one agent may spend in a month. When it is used up, the agent is blocked until next month.</li>
          <li><strong>Drafts per run, platform, Reddit limits</strong>: the few inputs an agent accepts, with fixed ranges.</li>
          <li><strong>Extra instructions</strong>: text added to the agent's prompt on every run, for example "focus on wind this week". It adds to the agent's prompt, and every draft still goes through the claims check.</li>
          <li><strong>Run now</strong>: starts one run immediately, using the values currently in the boxes. Some agents also take a one-off feature or timely angle.</li>
        </ul>
        <h3>Reading the card</h3>
        <p>
          The line under the buttons shows this month's spend against the budget and the last run's result. If a warning says the schedule in AWS and the saved setting disagree, toggle the switch off and on again.
        </p>
        <h3>If Run now does nothing useful</h3>
        <ul>
          <li><strong>blocked</strong> on the Runs page: the kill switch is on, the monthly cap or this agent's budget is used up, or it is switched off for a scheduled run. The message says which.</li>
          <li><strong>skipped</strong>: there was nothing to do (a quiet weather day, or no new Reddit threads). That is not an error and it cost nothing.</li>
          <li><strong>failed</strong>: open the run for its log. A missing or bad Claude key is the usual cause; check <a href="#settings">Settings</a>.</li>
        </ul>
        <Tip>A failed run is never retried automatically, so a problem cannot quietly spend money.</Tip>
      </>
    ),
  },
  {
    id: "runs-spend", label: "Runs & Spend",
    body: (
      <>
        <h3>Runs</h3>
        <p><a href="#runs">Runs</a> lists every time an agent ran: when, who started it (schedule or manual), the result, tokens used and cost. Click a row to see its log and links to the drafts it made.</p>
        <ul>
          <li><strong>ok</strong>: it finished; the message says how many drafts it saved.</li>
          <li><strong>skipped</strong>: nothing to do, no model call, no cost.</li>
          <li><strong>blocked</strong>: a spending control stopped it before any model call.</li>
          <li><strong>failed</strong>: something went wrong; the message and log say what.</li>
        </ul>
        <h3>Spend and the safety controls</h3>
        <p><a href="#spend">Spend</a> shows this month's Claude API cost, worked out from each run's token counts, against your monthly cap.</p>
        <ul>
          <li><strong>Monthly cap</strong> (starts at $10): checked before every model call and during a run. At the cap, every agent stops.</li>
          <li><strong>Per-agent budget</strong>: set on each agent's card.</li>
          <li><strong>Kill switch</strong>: one tick stops every agent from calling a model at once. Use it if anything looks wrong.</li>
          <li><strong>Failed runs are not retried</strong>, and schedules never run more often than you set.</li>
        </ul>
        <Watch>The figures here are the system's own estimate. The Claude Console is the source of truth for the bill, so also set a spend limit on the key's workspace there.</Watch>
        <h3>What a run costs</h3>
        <p>A video-script run of three drafts cost about 7 cents. Skipped runs cost nothing. The AWS side (storage, functions, the website) should be well under $2 a month at this size; that is an estimate, so check the AWS bill.</p>
      </>
    ),
  },
  {
    id: "settings", label: "Settings & Claude key",
    body: (
      <>
        <h3>What it is</h3>
        <p>The agents use a Claude API key to write drafts. You save it in <a href="#settings">Settings</a>. It is stored encrypted in your own AWS account and is never shown again, not even part of it.</p>
        <h3>Add or replace the key</h3>
        <ol>
          <li>In the Claude Console (console.anthropic.com), open <em>API keys</em> and create a key. Copy the full key at the moment it is created; the console only shows it once.</li>
          <li>Paste it into Settings and press <em>Check and save</em>. The key is first tested with Anthropic (a free request); it is saved only if Anthropic accepts it.</li>
          <li>Use <em>Test the saved key</em> any time to check that the saved key still works.</li>
        </ol>
        <h3>If it is rejected</h3>
        <ul>
          <li>The message shows what Anthropic said. <em>HTTP 401, invalid x-api-key</em> means Anthropic does not recognise the key: it is mistyped, cut short, deleted, or the wrong kind.</li>
          <li>It must be an API key (starts with <code>sk-ant-</code>) from the Claude Console. A login token from claude.ai or Claude Code, and Admin keys, do not work.</li>
          <li>A message saying it could not check right now means Anthropic could not be reached; nothing was saved, so try again.</li>
        </ul>
        <h3>Good practice</h3>
        <ul>
          <li>Create the key in a dedicated workspace and set a spend limit there, as a backstop to the cap on the Spend page.</li>
          <li>A replaced key reaches a running agent within about five minutes.</li>
          <li>To retire a key, delete it in the Claude Console and save a new one here.</li>
        </ul>
      </>
    ),
  },
];

export function Instructions() {
  const [topic, setTopic] = useState(() => hashParts()[1] || TOPICS[0]!.id);
  useEffect(() => {
    const onHash = () => { const id = hashParts()[1]; if (id && TOPICS.some((t) => t.id === id)) setTopic(id); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const current = TOPICS.find((t) => t.id === topic) ?? TOPICS[0]!;

  return (
    <div>
      <h2>Instructions</h2>
      <div className="tabs">
        {TOPICS.map((t) => (
          <a key={t.id} href={`#instructions/${t.id}`} className={`tabLink ${t.id === current.id ? "on" : ""}`} onClick={() => setTopic(t.id)}>{t.label}</a>
        ))}
      </div>
      <article className="card guide">{current.body}</article>
    </div>
  );
}
