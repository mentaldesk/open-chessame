<script lang="ts">
	import { untrack } from 'svelte';
	import Board from '#lib/components/Board.svelte';
	import CoachCard from '#lib/components/CoachCard.svelte';
	import OverlayToggles from '#lib/components/OverlayToggles.svelte';
	import { Coach, type Remark } from '#lib/coach.svelte.ts';
	import { LEVELS, movesText, opponent } from '#lib/levels.ts';
	import { post } from '#lib/line.ts';
	import { Overlays } from '#lib/overlays.svelte.ts';

	let { data } = $props();
	let game = $state(untrack(() => data.game));
	let busy = $state(false);
	let problem = $state('');
	const overlays = new Overlays();
	const coach = new Coach({
		level: untrack(() => data.game.coaching),
		player: () => game.color,
		rating: () => LEVELS[(game.level ?? 1) - 1]?.rating,
		offerAfter: () => data.offerAfter,
		took: (help) => void post('/api/play', { action: 'help', id: game.id, help }).catch(() => undefined),
	});

	const over = $derived(game.result !== 'unfinished');
	const foe = $derived(opponent(game.level ?? 1, game.color));
	const myTurn = $derived(game.position.turn === game.color);
	const verdict = $derived({ win: 'You won.', loss: 'You lost.', draw: 'A draw.', unfinished: '' }[game.result]);

	async function send(body: Record<string, unknown>) {
		busy = true;
		problem = '';
		try {
			game = await post('/api/play', { id: game.id, ...body });
		} catch (e) {
			problem = e instanceof Error ? e.message : String(e);
		}
		busy = false;
	}

	function setLevel(level: number) {
		coach.setLevel(level);
		post('/api/play', { action: 'coaching', id: game.id, level }).catch(() => undefined);
	}

	$effect(() => {
		if (!over && !myTurn && !busy && !problem) untrack(() => send({ action: 'reply' }));
	});

	$effect(() => {
		coach.watch(myTurn && !over && !busy ? { fen: game.position.fen, before: game.before, last: game.last } : undefined);
	});

	$effect(() => {
		if (game.before && game.last) coach.moved(game.before, game.last);
	});

	$effect(() => () => coach.stop());

	async function takeBack(remark: Remark) {
		await send({ action: 'takeback' });
		if (!problem) coach.tookBack(remark);
	}
</script>

<div class="split">
	<section>
		<div class="boardwrap">
			<Board position={game.position} lastMove={game.last ?? undefined} orientation={game.color} interactive={myTurn && !over && !busy}
				onmove={(uci) => send({ action: 'move', uci })} arrows={coach.arrow ? [coach.arrow] : []} {overlays} />
		</div>
		<div class="bar"><OverlayToggles {overlays} /></div>
	</section>
	<section>
		<div class="foe">
			<img src={foe.portrait} alt="" />
			<div><h1>You against {foe.name}</h1><p class="muted">Level {game.level ?? 1} · {game.opponent}</p></div>
		</div>
		<div class="line">{movesText(game.sans)}</div>
		<div class="card">
			{#if over}
				<p class={game.result === 'win' ? 'good' : game.result === 'loss' ? 'bad' : ''}>{game.ending} {verdict}</p>
			{:else}
				<p class="muted">{problem || (myTurn ? 'Your move.' : 'Maia is thinking…')}</p>
			{/if}
		</div>
		{#if !over}<CoachCard {coach} orientation={game.color} onlevel={setLevel} ontakeback={busy ? undefined : takeBack} />{/if}
		<div class="bar">
			{#if over}
				<a class="button primary" href="/games/{game.id}">Review this game</a>
				<a class="button" href="/play">New game</a>
			{:else}
				<button onclick={() => send({ action: 'resign' })} disabled={busy}>Resign</button>
			{/if}
		</div>
	</section>
</div>

<style>
	.foe {
		display: flex;
		gap: 14px;
		align-items: center;
		margin-bottom: 8px;
	}
	.foe img {
		width: 72px;
		height: 72px;
		border-radius: 12px;
		object-fit: cover;
		box-shadow: 0 0 0 2px var(--drift);
	}
	.foe p {
		margin: 0;
	}
</style>
