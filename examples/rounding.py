"""A trusted Python module can produce a review with the same CLI."""
import math

name = "roundNumber"
inputs = [[x] for x in (2.5, -2.5, 1.1, -1.9, -1.5, 1.5, 3, 0)]
candidates = {
    "nearest-even": round,
    "floor": math.floor,
    "ceiling": math.ceil,
    "toward-zero": math.trunc,
    "half-up": lambda x: math.floor(x + 0.5),
}
