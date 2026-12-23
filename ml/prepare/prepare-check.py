# Workout ranking — independent evaluation data
import csv, json, sys, datetime
from collections import Counter, defaultdict

# Group completed sets by date
days = defaultdict(Counter)
for r in csv.DictReader(open(sys.argv[1], encoding='utf-8-sig')):
    if r['set_type'] == 'warmup' or not r['reps'] or float(r['reps']) <= 0:
        continue
    d = datetime.date.fromisoformat(r['workout_start_time'][:10]).toordinal()
    days[d][r['exercise_title'].strip()] += 1

# Save dates relative to the first workout
json.dump(
    [[d - min(days), dict(days[d])] for d in sorted(days)],
    open('data/check-days.json', 'w'),
    separators=(',', ':')
)
