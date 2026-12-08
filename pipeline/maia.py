# SPDX-License-Identifier: AGPL-3.0-only
# /// script
# requires-python = "==3.12.*"
# dependencies = [
#   "maia3 @ git+https://github.com/CSSLab/maia3@1e13597c42d4858b7cfd7cfdae01e297263364b2",
#   "torch==2.15.0",
#   "onnx==1.23.2",
#   "onnxruntime==1.32.0",
# ]
#
# [tool.uv.sources]
# torch = [{ index = "pytorch-cpu", marker = "sys_platform == 'linux'" }]
#
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
# ///
"""Converts CSSLab's Maia-3 5M checkpoint into the ONNX file the app plays with, in $MAIA_DIR or data/maia."""

import hashlib
import os
import sys
from pathlib import Path

import chess
import numpy as np
import onnxruntime
import torch
from huggingface_hub import hf_hub_download
from maia3.dataset import tokenize_board
from maia3.uci import load_model, parse_args

REPO = "UofTCSSLab/Maia3-5M"
REVISION = "b6559de2398d7140b985f28fd2c19fb5e47ddabe"
SHA256 = "ba14208b2992d85502f5fb501934abf6aaaeb355e9f3fdf90e326911f562524f"
HISTORY = 8

out = Path(os.environ.get("MAIA_DIR", "data/maia")) / "maia3-5m.onnx"
checkpoint = hf_hub_download(REPO, "maia3-5m.pt", revision=REVISION)
got = hashlib.sha256(Path(checkpoint).read_bytes()).hexdigest()
if got != SHA256:
    sys.exit(f"maia3-5m.pt has SHA-256 {got}, not {SHA256}")

model = load_model(parse_args(["--model", "maia3-5m", "--checkpoint-path", checkpoint, "--device", "cpu", "--no-use-amp"]))


class Policy(torch.nn.Module):
    def __init__(self, maia):
        super().__init__()
        self.maia = maia

    def forward(self, tokens, elo_self, elo_oppo):
        policy, wdl, _ = self.maia(tokens, elo_self, elo_oppo)
        return policy, wdl


fens = [
    chess.STARTING_FEN,
    "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
    "r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R b KQkq - 6 8",
    "8/8/8/8/8/K7/1p5k/R7 b - - 0 1",
]
tokens = torch.stack([tokenize_board(chess.Board(f)).repeat(1, HISTORY) for f in fens])
elos = torch.tensor([400.0, 1100.0, 1500.0, 1900.0])
policy = Policy(model).eval()
with torch.no_grad():
    expected = policy(tokens, elos, elos)[0].numpy()


def rms_norm(self, x):
    eps = self.eps if self.eps is not None else torch.finfo(x.dtype).eps
    return x * torch.rsqrt(x.pow(2).mean(-1, keepdim=True) + eps) * self.weight


# aten::rms_norm has no ONNX operator before opset 23, which the TorchScript exporter can't reach.
torch.nn.RMSNorm.forward = rms_norm

out.parent.mkdir(parents=True, exist_ok=True)
partial = out.with_suffix(".part")
torch.onnx.export(
    policy,
    (tokens, elos, elos),
    str(partial),
    input_names=["tokens", "elo_self", "elo_oppo"],
    output_names=["policy", "wdl"],
    dynamic_axes={name: {0: "batch"} for name in ("tokens", "elo_self", "elo_oppo", "policy", "wdl")},
    opset_version=17,
    dynamo=False,
)

session = onnxruntime.InferenceSession(str(partial))
feeds = {"tokens": tokens.numpy(), "elo_self": elos.numpy(), "elo_oppo": elos.numpy()}
gap = float(np.abs(session.run(["policy"], feeds)[0] - expected).max())
if gap > 1e-3:
    partial.unlink()
    sys.exit(f"The ONNX model's move scores differ from PyTorch's by up to {gap}")
partial.replace(out)
print(f"Maia-3 is in {out}, matching PyTorch to within {gap:.1e}")
