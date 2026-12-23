# Workout ranking — run from FORM with the sources in docs/VALIDATION.md
import csv, datetime, json, sys
from collections import Counter, defaultdict

# Convert completed sets to daily exercise counts
def read(file, fmt):
    days = defaultdict(Counter)
    for r in csv.DictReader(open(file, encoding='utf-8-sig')):
        if r['set_type'] == 'warmup' or not r['reps'] or float(r['reps']) <= 0:
            continue
        day = datetime.datetime.strptime(r['start_time'], fmt).date().toordinal()
        days[day][r['exercise_title'].strip()] += 1
    return [[d - min(days), dict(days[d])] for d in sorted(days)]

# Write both training logs
json.dump(
    [read(sys.argv[1], '%d %b %Y, %H:%M'), read('data/kaggle/cleaned_workouts.csv', '%b %d, %Y, %I:%M %p')],
    open('data/training-days.json', 'w'),
    separators=(',', ':')
)
