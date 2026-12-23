"""Fetch only the two PMSys tables per participant for offline evaluation."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen
import sys

# Fatigue data — output folder
folder = Path(sys.argv[1])
folder.mkdir(exist_ok=True, parents=True)

# Download and verify one participant table
def fetch(pair):
    i, table = pair
    target = folder / f'p{i:02}-{table}.csv'
    for mode in ('resolve', 'raw'):
        url = f'https://huggingface.co/datasets/aai530-group6/pmdata/{mode}/main/p{i:02}/pmsys/{table}.csv'
        try:
            with urlopen(url, timeout=40) as response:
                data = response.read()
            if data.startswith((b'effective_time_frame,', b'end_date_time,')):
                target.write_bytes(data)
                return
        except OSError:
            continue
    raise RuntimeError(f'Cannot retrieve {target.name}')

# Fetch activity and wellness records
with ThreadPoolExecutor(5) as workers:
    list(workers.map(fetch, [(i, t) for i in range(1, 17) for t in ('srpe', 'wellness')]))
