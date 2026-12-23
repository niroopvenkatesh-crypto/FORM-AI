"""Run from FORM with the two original Kaggle ZIPs in the order in docs/VALIDATION.md."""
import csv
import io
import json
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path
from zipfile import ZipFile

# Rep predictor — retain only anonymous set measurements and relative days
def read_log(path, filename, time_key, time_format, scale):
    with ZipFile(path) as archive, archive.open(filename) as stream:
        rows = csv.DictReader(io.TextIOWrapper(stream, encoding='utf-8-sig'))
        output = []
        sessions = {}
        for row in rows:
            name = row['exercise_title'].strip()
            if row['set_type'] != 'normal' or not name or '(Band)' in name or 'Assisted' in name:
                continue
            weight = float(row.get('weight_kg', row.get('weight_lbs')) or 0)
            kg = round(weight * scale, 2)
            reps = float(row['reps'] or 0)
            if not (kg > 0 and reps.is_integer() and 1 <= reps <= 50):
                continue
            effort = float(row['rpe']) if row.get('rpe') else None
            date = datetime.strptime(row[time_key], time_format).date().toordinal()
            output.append([date, name, kg, int(reps), effort, sessions.setdefault(row.get('workout_id', row[time_key]), len(sessions))])
    counts = Counter(r[1] for r in output)
    first = min(r[0] for r in output)
    # Sort by day and retain exercises with at least three sets in this log.
    return [[d-first, *fields] for d, *fields in sorted(output, key=lambda r: r[0]) if counts[fields[0]] >= 3]


# Unit conversion — only the first export uses pounds
logs = {
    'Hevy': read_log(sys.argv[1], 'Hevy_workouts_log_100_weeks.csv',
                     'start_time', '%d %b %Y, %H:%M', 0.45359237),
    'Fitness App': read_log(sys.argv[2], 'kaggle_flattened_sets.csv',
                            'workout_start_time', '%Y-%m-%d %H:%M:%S', 1)
}
Path('data/rep-logs.json').write_text(json.dumps(logs, separators=(',', ':')), encoding='utf-8')
for source, rows in logs.items():
    print(source, len(rows), len(set(r[1] for r in rows)))
