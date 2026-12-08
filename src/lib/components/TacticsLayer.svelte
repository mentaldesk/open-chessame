<script lang="ts">
	import type { Tactics } from '../tactics.ts';
	import { cellStyle } from './cells.ts';

	interface Props {
		found: Tactics;
		orientation: 'white' | 'black';
		focus: string[];
		onpoint: (ids: string[]) => void;
		onpick: (ids: string[]) => void;
	}
	let { found, orientation, focus, onpoint, onpick }: Props = $props();

	const uid = $props.id();
	const SQUARES = Array.from({ length: 64 }, (_, i) => i);

	interface Mark {
		square: number;
		kind: 'pin' | 'fork';
		solid: boolean;
		ids: string[];
		label: string[];
	}

	const marks = $derived.by(() => {
		const byKey = new Map<string, Mark>();
		const add = (square: number, kind: Mark['kind'], solid: boolean, id: string, text: string) => {
			const key = `${square}${kind}${solid}`;
			const mark = byKey.get(key) ?? { square, kind, solid, ids: [], label: [] };
			mark.ids.push(id);
			mark.label.push(text);
			byKey.set(key, mark);
		};
		for (const p of found.pins) {
			add(p.pinner, 'pin', true, p.id, p.text);
			add(p.pinned, 'pin', false, p.id, p.text);
		}
		for (const f of found.forks) {
			add(f.attacker, 'fork', true, f.id, f.text);
			for (const t of f.targets) add(t, 'fork', false, f.id, f.text);
		}
		const bySquare = new Map<number, Mark[]>();
		for (const m of byKey.values()) bySquare.set(m.square, [...(bySquare.get(m.square) ?? []), m]);
		return [...bySquare];
	});

	const pins = $derived(found.pins.filter((p) => focus.includes(p.id)));
	const forks = $derived(found.forks.filter((f) => focus.includes(f.id)));
	const involved = $derived(new Set([...pins.flatMap((p) => [p.pinner, p.pinned, p.behind]), ...forks.flatMap((f) => [f.attacker, ...f.targets])]));
	const spotlight = $derived(involved.size > 0);

	const centre = (square: number) => {
		const file = square & 7, rank = square >> 3;
		return orientation === 'white' ? [file + 0.5, 7.5 - rank] : [7.5 - file, rank + 0.5];
	};

	/** A line between two squares' centres, trimmed so it doesn't cover the pieces. */
	function segment(from: number, to: number) {
		const [x1, y1] = centre(from), [x2, y2] = centre(to);
		const len = Math.hypot(x2 - x1, y2 - y1), dx = (x2 - x1) / len, dy = (y2 - y1) / len;
		return { x1: x1 + dx * 0.3, y1: y1 + dy * 0.3, x2: x2 - dx * 0.32, y2: y2 - dy * 0.32 };
	}

	const lines = $derived([
		...pins.flatMap((p) => [{ ...segment(p.pinner, p.pinned), dashed: false }, { ...segment(p.pinned, p.behind), dashed: true }]),
		...forks.flatMap((f) => f.targets.map((t) => ({ ...segment(f.attacker, t), dashed: false })))
	]);
</script>

<div class="layer">
	{#if spotlight}
		{#each SQUARES.filter((sq) => !involved.has(sq)) as square (square)}
			<span class="cell fade" style={cellStyle(square, orientation)}></span>
		{/each}
		<svg viewBox="0 0 8 8" aria-hidden="true">
			<defs>
				<marker id="{uid}-head" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse">
					<path d="M0 0L10 5L0 10z" fill="#1d1b17" stroke="#fff" stroke-width="1.2" />
				</marker>
			</defs>
			{#each lines as l, i (i)}
				<line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} class="halo" class:dashed={l.dashed} />
				<line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} class="stroke" class:dashed={l.dashed} marker-end="url(#{uid}-head)" />
			{/each}
		</svg>
	{/if}
	{#each marks as [square, here] (square)}
		<span class="cell marks" class:dim={spotlight && !involved.has(square)} style={cellStyle(square, orientation)}>
			{#each here as m (`${m.kind}${m.solid}`)}
			<button
				class="mark"
				class:solid={m.solid}
				class:on={m.ids.some((id) => focus.includes(id))}
				aria-label={m.label.join(' ')}
				onpointerenter={() => onpoint(m.ids)}
				onpointerleave={() => onpoint([])}
				onfocus={() => onpoint(m.ids)}
				onblur={() => onpoint([])}
				onclick={() => onpick(m.ids)}
			>
				<svg viewBox="0 0 16 16" aria-hidden="true">
					{#if m.kind === 'pin'}
						<path d="M5 1.8h6M6.4 1.8v4.1L4 8.6h8L9.6 5.9V1.8M8 8.6v5.8" />
					{:else}
						<path d="M8 14.6V9.4L3.4 4.2M8 9.4l4.6-5.2M3.2 7.6V4h3.6M12.8 7.6V4H9.2" />
					{/if}
				</svg>
			</button>
			{/each}
		</span>
	{/each}
</div>

<style>
	.layer {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: 4;
	}
	.cell {
		position: absolute;
		width: 12.5%;
		height: 12.5%;
	}
	.fade {
		background: rgb(10 19 22 / 0.62);
	}
	svg[viewBox='0 0 8 8'] {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}
	line {
		stroke-linecap: round;
		fill: none;
	}
	.halo {
		stroke: #fff;
		stroke-width: 0.2;
	}
	.stroke {
		stroke: #1d1b17;
		stroke-width: 0.1;
	}
	.dashed {
		stroke-dasharray: 0.22 0.16;
	}
	.halo.dashed {
		stroke-dasharray: none;
		stroke-opacity: 0.7;
	}
	.marks {
		display: flex;
		flex-direction: row-reverse;
		align-items: flex-start;
		gap: 2%;
		padding: 3%;
	}
	.marks.dim {
		opacity: 0.35;
	}
	.mark {
		pointer-events: auto;
		flex: none;
		width: max(16px, 4cqw);
		height: max(16px, 4cqw);
		padding: 0;
		border-radius: 50%;
		border: max(1px, 0.2cqw) solid #1d1b17;
		background: #fff;
		color: #1d1b17;
		display: grid;
		place-items: center;
		cursor: help;
	}
	.mark.solid {
		background: #1d1b17;
		color: #fff;
		border-color: #fff;
	}
	.mark.on {
		box-shadow: 0 0 0 max(2px, 0.4cqw) #f5c518;
	}
	.mark svg {
		width: 72%;
		height: 72%;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.7;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
