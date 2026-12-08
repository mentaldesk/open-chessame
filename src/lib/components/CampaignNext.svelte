<script lang="ts">
	import { page } from '$app/state';
	import type { Side } from '#lib/campaign.ts';
	import { placeText, stepHref, stepLabel } from '#lib/next-step.ts';
	import type { NextStep } from '#lib/server/campaign.ts';

	let { side }: { side: Side } = $props();
	let step = $state<NextStep>();

	$effect(() => {
		fetch(`/api/campaign?side=${side}`)
			.then((r) => r.json() as Promise<NextStep>)
			.then((s) => (step = s))
			.catch(() => (step = { kind: 'done', side }));
	});

	const href = $derived(step && stepHref(step));
</script>

{#if step}
	<!-- The same page again, such as more lines to tend, has to load afresh. -->
	<a class="button primary" {href} data-sveltekit-reload={href === page.url.pathname + page.url.search ? '' : undefined}>{stepLabel(step)} →</a>
	{#if 'place' in step}<span class="muted small">{placeText(step.place)}</span>{/if}
{:else}
	<span class="muted small">Finding the next step…</span>
{/if}
