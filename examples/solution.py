import re


def solve(text):
    return re.sub(r"[\s_-]+", "-", text.strip().lower())
