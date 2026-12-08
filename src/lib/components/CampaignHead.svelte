<script lang="ts">
	import type { Side } from '#lib/campaign.ts';
	import { mapLink } from '#lib/next-step.ts';
	import type { Place } from '#lib/server/campaign.ts';

	let { side, place, title }: { side: Side; place?: Place; title: string } = $props();
</script>

<div class="head">
	<nav class="crumbs" aria-label="Campaign">
		<a href={mapLink(side)}>{side === 'white' ? 'The Sea' : 'The Forest'}</a>
		{#if place}
			<span>›</span><a href={mapLink(side, place.opening)}>{place.name}</a>
			{#if place.level !== null}<span>›</span><span>Level {place.level} · {place.grown} of {place.lines} lines grown</span>{/if}
		{/if}
		<a class="back" href={mapLink(side, place?.opening)}>Back to the campaign</a>
	</nav>
	<h1>{title}</h1>
</div>

<style>
	.head {
		margin-bottom: 8px;
	}
	.crumbs {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 8px;
		align-items: baseline;
		font-size: 14px;
		color: var(--muted);
	}
	.back {
		margin-left: auto;
	}
	h1 {
		margin: 4px 0 0;
		font-size: 1.5rem;
	}
</style>
