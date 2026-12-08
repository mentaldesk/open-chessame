<script lang="ts">
	import { winShare } from '../line.ts';

	let { cp, orientation = 'white' }: { cp: number; orientation?: 'white' | 'black' } = $props();
	const text = $derived(Math.abs(cp) >= 9000 ? 'M' : (Math.abs(cp) / 100).toFixed(1));
</script>

<div class="evalbar" class:flipped={orientation === 'black'} title="Engine evaluation">
	<div class="fill" style:height="{winShare(cp)}%"></div>
	<div class="text" class:black={cp < 0}>{text}</div>
</div>

<style>
	.evalbar {
		width: 20px;
		border-radius: 4px;
		overflow: hidden;
		background: #403d39;
		border: 1px solid var(--line);
		position: relative;
		display: flex;
		flex-direction: column-reverse;
	}
	.evalbar.flipped {
		flex-direction: column;
	}
	.fill {
		background: #f4f1ea;
		transition: height 0.3s;
	}
	.text {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 3px;
		text-align: center;
		font-size: 9px;
		font-weight: 700;
		color: #403d39;
	}
	.text.black,
	.flipped .text:not(.black) {
		bottom: auto;
		top: 3px;
	}
	.text.black {
		color: #f4f1ea;
	}
	.flipped .text.black {
		top: auto;
		bottom: 3px;
	}
	.flipped .text:not(.black) {
		color: #403d39;
	}
</style>
