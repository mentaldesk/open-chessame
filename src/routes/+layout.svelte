<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import About from '#lib/components/About.svelte';
	import Help from '#lib/components/Help.svelte';
	import UpdateNotice from '#lib/components/UpdateNotice.svelte';
	import Zoom from '#lib/components/Zoom.svelte';
	import { narrator } from '#lib/narrator.svelte.ts';

	let { children, data } = $props();
	let about = $state<About>();
	const campaign = $derived(page.url.searchParams.has('campaign'));
	const on = (path: string) => (path === '/campaign' && campaign) || (!campaign && (path === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(path)));
	const SCENES: [string, string][] = [['/o/', 'grotto'], ['/review', 'shore'], ['/play', 'deep'], ['/games', 'archive'], ['/profile', 'grotto']];
	const scene = $derived((!campaign && SCENES.find(([path]) => page.url.pathname.startsWith(path))?.[1]) || 'tree');

	onMount(() => void narrator.carryOverVoice());
</script>

<svelte:head><title>Open Chessame</title></svelte:head>

<div class="app" data-pieces={data.pieces}>
<div class="scene" style:background-image="url(/theme/{scene}.webp)"></div>
<nav>
	<a class="brand" href="/">Open Chessame</a>
	<a href="/" class:on={on('/') || on('/o')}><img src="/theme/icons/openings.webp" alt="" />Openings</a>
	<a href="/campaign" class:on={on('/campaign')}><img src="/theme/icons/campaign.webp" alt="" />Campaign</a>
	<a href="/review" class:on={on('/review')}><img src="/theme/icons/review.webp" alt="" />Review{#if data.due}<span class="badge">{data.due}</span>{/if}</a>
	<a href="/play" class:on={on('/play')}><img src="/theme/icons/play.webp" alt="" />Play</a>
	<a href="/games" class:on={on('/games')}><img src="/theme/icons/games.webp" alt="" />My games</a>
	<span class="end">
		<Zoom />
		{#if data.speech}
			<button aria-pressed={narrator.on} onclick={() => (narrator.on = !narrator.on)} title="Explanations are read aloud the first time you reach them">Narration {narrator.on ? 'on' : 'off'}</button>
		{/if}
		<Help onabout={() => about?.open()} />
		<a href="/profile" class:on={on('/profile')}><img src="/theme/icons/profile.webp" alt="" />Profile</a>
	</span>
</nav>
<UpdateNotice />
<About bind:this={about} />
<main>{@render children()}</main>
</div>

<style>
	.app {
		display: contents;
	}
	.scene {
		position: fixed;
		inset: 0;
		background: var(--bg) center / cover no-repeat;
	}
	.scene::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(rgb(10 19 22 / 0.55), rgb(10 19 22 / 0.86) 50%, rgb(10 19 22 / 0.95));
	}
	.end {
		margin-left: auto;
		display: flex;
		gap: 18px;
		align-items: center;
	}
	.end button {
		font-size: 13px;
		padding: 3px 9px;
	}
</style>
