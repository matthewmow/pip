# Turns wake phrases into BPE tokens for KEYWORDS in public/wake.js.
#   pip install sentencepiece && python tools/wake/tokens.py "hey pip pip" "hey pipster"
# The model's vocabulary is in tools/wake/bpe.model (copied from the GigaSpeech KWS model by the
# build-wake-word workflow). Every token printed must appear in tools/wake/tokens.txt.
import os
import sys

import sentencepiece as spm

here = os.path.dirname(os.path.abspath(__file__))
sp = spm.SentencePieceProcessor(model_file=os.path.join(here, 'bpe.model'))
for phrase in sys.argv[1:] or ['hey pip pip']:
    p = phrase.upper()
    print(' '.join(sp.encode(p, out_type=str)), '@' + p.replace(' ', '_'))
