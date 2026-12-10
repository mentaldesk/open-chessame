<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { AGENT_PRESETS, type AiSetup, OLLAMA_URL, TIERS, agentModel, isReady } from '#lib/ai.ts';
	import { COACH_LEVELS } from '#lib/coaching.ts';
	import { PIECE_SETS } from '#lib/pieces.ts';
	import { post } from '#lib/line.ts';
	import { narrator } from '#lib/narrator.svelte.ts';
	import { VOICES } from '#lib/voices.ts';

	let { data } = $props();

	let sync = $derived(data.sync);
	let waiting = $state(false);
	let confirming = $state(false);
	let accountError = $state('');
	let now = $state(Date.now());

	$effect(() => {
		const tick = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(tick);
	});

	const polling = $derived(waiting || sync.syncing);

	$effect(() => {
		if (!polling) return;
		const poll = setInterval(async () => {
			const wasSyncing = sync.syncing;
			try {
				sync = await (await fetch('/api/account')).json();
			} catch {
				return;
			}
			if ((waiting && sync.lichess) || (wasSyncing && !sync.syncing)) {
				waiting = false;
				await invalidateAll();
			}
		}, 2000);
		return () => clearInterval(poll);
	});

	$effect(() => {
		if (!waiting) return;
		const giveUp = setTimeout(() => (waiting = false), 10 * 60_000);
		return () => clearTimeout(giveUp);
	});

	async function account(body: Record<string, unknown>) {
		accountError = '';
		try {
			sync = await post<typeof sync>('/api/account', body);
			await invalidateAll();
		} catch (error) {
			accountError = (error as Error).message;
		}
	}

	async function signIn() {
		accountError = '';
		try {
			const { url } = await post<{ url: string }>('/api/account', { action: 'sign-in', here: !window.desktop });
			if (!window.desktop) return location.assign(url);
			window.open(url);
			waiting = true;
		} catch (error) {
			accountError = (error as Error).message;
		}
	}

	function syncNow() {
		sync = { ...sync, syncing: true };
		account({ action: 'sync' });
	}

	const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

	function ago(at: string) {
		const minutes = Math.round((Date.parse(at) - now) / 60_000);
		if (minutes > -60) return relative.format(minutes, 'minute');
		if (minutes > -24 * 60) return relative.format(Math.round(minutes / 60), 'hour');
		return relative.format(Math.round(minutes / (24 * 60)), 'day');
	}

	const time = (at: string) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

	let editing = $state<string>();
	let saving = $state<string>();
	let drafts = $state<Record<string, string>>({});
	let errors = $state<Record<string, string>>({});

	async function saveUsername(event: Event, site: string, username = drafts[site] ?? '') {
		event.preventDefault();
		saving = site;
		errors[site] = '';
		try {
			await post('/api/profile', { site, username });
			editing = undefined;
			drafts[site] = '';
			await invalidateAll();
		} catch (error) {
			errors[site] = (error as Error).message;
		}
		saving = undefined;
	}

	let voiceError = $state('');
	let coachError = $state('');
	let piecesError = $state('');

	async function saveCoaching(body: Record<string, unknown>) {
		coachError = '';
		try {
			await post('/api/profile', body);
			await invalidateAll();
		} catch (error) {
			coachError = (error as Error).message;
		}
	}

	async function choosePieces(pieces: string) {
		piecesError = '';
		try {
			await post('/api/profile', { pieces });
			await invalidateAll();
		} catch (error) {
			piecesError = (error as Error).message;
		}
	}

	const setup = $derived(data.aiSetup);
	let aiError = $state('');
	let testing = $state(false);
	let tested = $state<{ ms: number; error?: string }>();
	let models = $state<string[]>([]);
	let modelsError = $state('');

	async function saveAi(next: AiSetup | Record<string, unknown>) {
		aiError = '';
		tested = undefined;
		try {
			await post('/api/profile', { ai: next });
			await invalidateAll();
		} catch (error) {
			aiError = (error as Error).message;
		}
	}

	async function testAi() {
		testing = true;
		tested = undefined;
		try {
			tested = await post('/api/profile', { aiTest: true });
			await invalidateAll();
		} catch (error) {
			tested = { ms: 0, error: (error as Error).message };
		}
		testing = false;
	}

	const localUrl = $derived(setup.kind === 'local' ? setup.url : '');
	$effect(() => {
		if (!localUrl) return;
		modelsError = '';
		post<string[]>('/api/profile', { localModels: localUrl }).then((m) => (models = m), (error) => ((models = []), (modelsError = (error as Error).message)));
	});

	const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

	async function chooseVoice(voice: string) {
		voiceError = '';
		try {
			await post('/api/profile', { voice });
			await invalidateAll();
			narrator.say(`sample:${voice}`, 'sample=1', true);
		} catch (error) {
			voiceError = (error as Error).message;
		}
	}
</script>

<h1>Profile</h1>

<section class="card" id="sync">
	<h2>Sync</h2>
	{#if sync.lichess}
		<div class="bar">
			<span>Signed in with Lichess as <a href="https://lichess.org/@/{sync.lichess.username}" target="_blank" rel="noreferrer"><b>{sync.lichess.username}</b></a></span>
			<button onclick={() => account({ action: 'sign-out' })}>Sign out</button>
		</div>
		<div class="bar">
			{#if sync.update}<span class="bad">This version of Open Chessame can no longer sync. Update it to sync again.</span>
			{:else if sync.syncing}<span class="muted">Syncing…</span>
			{:else if sync.error}<span class="bad">Couldn't sync.</span><span class="muted small">{sync.error}{#if sync.retryAt} Trying again at {time(sync.retryAt)}.{/if}</span>
			{:else if sync.syncedAt}<span>Last synced {ago(sync.syncedAt)}.</span>
			{:else}<span class="muted">Not synced yet.</span>{/if}
			{#if !sync.update}<button onclick={syncNow} disabled={sync.syncing}>Sync now</button>{/if}
		</div>
		<h3>Machines</h3>
		{#await data.devices}
			<p class="muted small">Asking the server…</p>
		{:then devices}
			{#if typeof devices === 'string'}
				<p class="bad">{devices}</p>
			{:else if devices}
				{#each devices as d (d.id)}
					<div class="bar">
						<b>{d.name}</b>
						<span class="muted small">Signed in {new Date(d.createdAt).toLocaleDateString()}, last active {ago(d.lastSeenAt)}</span>
						{#if d.current}<span class="muted small">(this machine)</span>
						{:else}<button onclick={() => account({ action: 'sign-out-device', id: d.id })}>Sign out</button>{/if}
					</div>
				{/each}
			{/if}
		{/await}
		<div class="bar">
			<a href="/api/account/export" download>Download everything the server keeps</a>
		</div>
		{#if confirming}
			<p class="bad">Delete your account and everything the server keeps for it? Every machine is signed out. What's on each machine stays on it.</p>
			<div class="bar">
				<button onclick={() => ((confirming = false), account({ action: 'delete-account' }))}>Delete my account</button>
				<button onclick={() => (confirming = false)}>Cancel</button>
			</div>
		{:else}
			<div class="bar"><button onclick={() => (confirming = true)}>Delete account…</button></div>
		{/if}
	{:else}
		{#if sync.signedOut}<p class="bad">{sync.signedOut}</p>{/if}
		<div class="bar">
			<button onclick={signIn} disabled={waiting}>{waiting ? 'Waiting for Lichess…' : 'Sign in with Lichess'}</button>
			{#if waiting}
				<span class="muted small">Approve it in your browser.</span>
				<button onclick={() => (waiting = false)}>Cancel</button>
			{/if}
		</div>
		<p class="muted small">
			Sign in to keep your progress the same on every computer you use Open Chessame on.
			You sign in with your Lichess account, so there's no password to make and Open Chessame never sees yours.
		</p>
	{/if}
	{#if accountError}<p class="bad">{accountError}</p>{/if}
</section>

<section class="card">
	<h2>Your games</h2>
	{#each data.accounts as a (a.id)}
		{#if a.user && editing !== a.id}
			<div class="bar">
				<span class="site">{a.name}</span>
				<a href={a.url} target="_blank" rel="noreferrer"><b>{a.user}</b></a>
				<button onclick={() => ((editing = a.id), (drafts[a.id] = a.user!))}>Change</button>
				<button onclick={(e) => saveUsername(e, a.id, '')}>Remove</button>
				{#if errors[a.id]}<span class="bad">{errors[a.id]}</span>{/if}
			</div>
		{:else}
			<form class="bar" onsubmit={(e) => saveUsername(e, a.id)}>
				<label class="site" for="user-{a.id}">{a.name}</label>
				<input id="user-{a.id}" bind:value={drafts[a.id]} placeholder="Your {a.name} username" autocomplete="off" spellcheck="false" required />
				<button type="submit" disabled={saving === a.id}>{saving === a.id ? `Checking with ${a.name}…` : 'Save'}</button>
				{#if editing === a.id}<button type="button" onclick={() => (editing = undefined)}>Cancel</button>{/if}
				{#if errors[a.id]}<span class="bad">{errors[a.id]}</span>{/if}
			</form>
		{/if}
	{/each}
	<p class="muted small">
		Lichess and Chess.com publish every player's games, so a username is all that's needed: no password or token.
		<a href="/games">My games</a> brings in your new standard games once a day.
	</p>
</section>

<section class="card">
	<h2>Narrator</h2>
	{#if data.speech}
		<div class="bar">
			<label for="voice">Voice</label>
			<select id="voice" value={narrator.voice} onchange={(e) => chooseVoice(e.currentTarget.value)}>
				{#each VOICES as v (v.id)}<option value={v.id}>{v.name} ({v.accent})</option>{/each}
			</select>
			{#if voiceError}<span class="bad">{voiceError}</span>{/if}
		</div>
		<p class="muted small">You hear a sample when you choose a voice. Turn narration on or off in the top bar.</p>
	{:else}
		<p class="muted">Narration is not set up. Run <code>pnpm narration</code>, then restart the app.</p>
	{/if}
</section>

<section class="card">
	<h2>Pieces</h2>
	<div class="sets">
		{#each PIECE_SETS as set (set.id)}
			<button class="set" aria-pressed={page.data.pieces === set.id} onclick={() => choosePieces(set.id)}>
				<span class="preview">
					{#each ['wking', 'wbishop', 'wpawn', 'bknight', 'bbishop', 'bpawn'] as piece (piece)}<img src="/theme/pieces/{set.id}/{piece}.webp" alt="" />{/each}
				</span>
				<b>{set.name}</b>
				<span class="muted small">{set.says}</span>
			</button>
		{/each}
	</div>
	{#if piecesError}<p class="bad">{piecesError}</p>{/if}
</section>

<section class="card" id="ai-coach">
	<h2>AI coach</h2>
	<p class="muted small">An AI writes the replies to Ask why, explanations of the mistakes in your games, the coach's ideas while you play and the choices in Why drills. The course, its narration, review, sparring and Maia work without one.</p>
	{#if data.claudeCli}<p class="muted small">CHESSAME_AI=claude-cli is set, so the app uses the claude CLI whatever you choose here.</p>{/if}
	<div class="kinds">
		<label><input type="radio" name="ai-kind" checked={setup.kind === 'none'} onchange={() => saveAi({ kind: 'none' })} /> None</label>
		<label><input type="radio" name="ai-kind" checked={setup.kind === 'agent'} onchange={() => saveAi({ kind: 'agent', preset: 'claude' })} /> An agent you already use</label>
		<label><input type="radio" name="ai-kind" checked={setup.kind === 'local'} onchange={() => saveAi({ kind: 'local', url: OLLAMA_URL, model: '' })} /> A local model</label>
	</div>
	{#if setup.kind === 'agent'}
		<div class="bar">
			<label class="site" for="agent">Agent</label>
			<select id="agent" value={setup.preset} onchange={(e) => saveAi({ kind: 'agent', preset: e.currentTarget.value })}>
				{#each AGENT_PRESETS as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
			</select>
		</div>
		<div class="bar">
			<label class="site" for="agent-command">Command</label>
			<input id="agent-command" class="wide" value={setup.command} placeholder="The command that starts the agent over ACP" spellcheck="false" autocomplete="off"
				onchange={(e) => {
					const command = e.currentTarget.value.trim();
					const preset = AGENT_PRESETS.find((p) => p.command === command)?.id ?? 'custom';
					saveAi({ kind: 'agent', preset, command, models: preset === setup.preset ? setup.models : {}, choices: preset === setup.preset ? setup.choices : [] });
				}} />
		</div>
		{#each setup.choices.length ? TIERS : [] as tier (tier.id)}
			<div class="bar">
				<label class="site" for="model-{tier.id}">{tier.name}</label>
				<select id="model-{tier.id}" value={agentModel(setup, tier.id)} onchange={(e) => saveAi({ ...setup, models: { ...setup.models, [tier.id]: e.currentTarget.value } })}>
					<option value="">The agent's default</option>
					{#each setup.choices as c (c.value)}<option value={c.value}>{c.name}</option>{/each}
				</select>
			</div>
		{/each}
		<p class="muted small">
			Sign in with the agent's own login: the app never sees a key. The app gives the agent no tools and turns down anything it asks to do, so all it can do is write.
			The npx commands need <a href="https://nodejs.org" target="_blank" rel="noreferrer">Node.js</a>.
			{#if !setup.choices.length}Test the agent to choose its models.{/if}
		</p>
	{:else if setup.kind === 'local'}
		<div class="bar">
			<label class="site" for="local-url">Server</label>
			<input id="local-url" class="wide" value={setup.url} spellcheck="false" autocomplete="off" onchange={(e) => saveAi({ ...setup, url: e.currentTarget.value })} />
			{#if modelsError}<span class="bad">{modelsError}</span>{/if}
		</div>
		<div class="bar">
			<label class="site" for="local-model">Model</label>
			{#if models.length}
				<select id="local-model" value={setup.model} onchange={(e) => saveAi({ ...setup, model: e.currentTarget.value })}>
					{#if !models.includes(setup.model)}<option value={setup.model}>{setup.model || 'Choose a model'}</option>{/if}
					{#each models as m (m)}<option value={m}>{m}</option>{/each}
				</select>
			{:else}
				<input id="local-model" value={setup.model} placeholder="e.g. qwen3.6:35b" spellcheck="false" autocomplete="off" onchange={(e) => saveAi({ ...setup, model: e.currentTarget.value })} />
			{/if}
		</div>
		<p class="muted small">
			Ollama, or any OpenAI-compatible server such as LM Studio or llama.cpp, with the model serving every task.
			Local models' explanations are vaguer than a frontier model's and sometimes wrong.
			Use a model of about 26B or more, such as qwen3.6:35b or gemma4:26b. Those take about 20 GB of memory, so they need a machine with 32 GB.
		</p>
	{/if}
	{#if setup.kind !== 'none'}
		<div class="bar">
			<button onclick={testAi} disabled={testing || !isReady(setup)}>{testing ? 'Testing…' : 'Test'}</button>
			{#if testing}<span class="muted small">The first request can take a minute while the {setup.kind === 'agent' ? 'agent starts' : 'model loads'}.</span>
			{:else if tested?.error}<span class="bad">Failed after {seconds(tested.ms)}: {tested.error}</span>
			{:else if tested}<span class="good">Worked in {seconds(tested.ms)}.</span>
			{:else if !isReady(setup)}<span class="muted small">{setup.kind === 'agent' ? 'Enter the command that starts the agent.' : 'Choose a model.'}</span>{/if}
		</div>
	{/if}
	{#if aiError}<p class="bad">{aiError}</p>{/if}
</section>

<section class="card">
	<h2>Coaching</h2>
	<div class="bar">
		<label for="coaching">Coach in new games</label>
		<select id="coaching" value={data.coaching.level} onchange={(e) => saveCoaching({ coaching: Number(e.currentTarget.value) })}>
			{#each COACH_LEVELS as l (l.level)}<option value={l.level}>{l.name}</option>{/each}
		</select>
		{#if coachError}<span class="bad">{coachError}</span>{/if}
	</div>
	<p class="muted small">{COACH_LEVELS.find((l) => l.level === data.coaching.level)?.says} You can pick another level before each game and change it during one.</p>
	<div class="bar">
		<label for="offer-after">Offer help after</label>
		<input id="offer-after" class="seconds" type="number" min="10" max="600" step="5" value={data.coaching.offerAfter}
			onchange={(e) => saveCoaching({ offerAfter: Number(e.currentTarget.value) })} />
		<span>seconds</span>
	</div>
	<p class="muted small">At Offers help and above, the coach offers help once you've been thinking this long, and only when something is at stake. When a natural move would be a blunder, it offers at half the time.</p>
</section>

<style>
	.sets {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
		gap: 12px;
	}
	.set {
		display: flex;
		flex-direction: column;
		gap: 4px;
		text-align: left;
		padding: 12px;
	}
	.preview {
		display: flex;
		background: url(/theme/board.webp) center / 200% auto;
		border-radius: 6px;
		padding: 4px;
	}
	.preview img {
		width: calc(100% / 6);
		aspect-ratio: 1;
	}
	h1 {
		margin-bottom: 14px;
	}
	h3 {
		margin: 14px 0 6px;
		font-size: 15px;
	}
	.card .bar {
		margin: 0 0 9px;
	}
	.small {
		font-size: 13px;
	}
	input, select {
		font: inherit;
		color: var(--ink);
		background: var(--bg);
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 5px 8px;
	}
	input {
		width: 16em;
		max-width: 100%;
	}
	.site {
		min-width: 5.5em;
	}
	input.seconds {
		width: 5em;
	}
	input.wide {
		width: 28em;
	}
	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
		margin: 0 0 12px;
	}
	.kinds input {
		width: auto;
	}
</style>
