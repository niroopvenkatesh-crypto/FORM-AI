// # Rep predictor — exercise, load and RPE inputs
'use strict';

// # A later edit or prediction invalidates every earlier response.
let estimateVersion = 0;
let catalogueVersion = 0;
function invalidateEstimate() {
  estimateVersion++;
  if (document.getElementById('predict-form').onsubmit)
    document.getElementById('predict-button').disabled = false;
  document.getElementById('ml-result').textContent = '—';
}

// # Rep predictor — load available exercises
async function loadPredictor() {
  const catalogue = ++catalogueVersion;
  invalidateEstimate();
  // # Find the exercise, load, effort and submit controls
  const el = (id) => document.getElementById(id),
    exercise = el('ml-exercise'),
    weight = el('ml-weight'),
    rpe = el('ml-rpe'),
    button = el('predict-button');
  try {
    const model = await api('/api/model');
    if (catalogue !== catalogueVersion) return;
    el('model-source').textContent =
      `${model.personal} personal sets ready · ${model.records.toLocaleString()} public sets · ${model.exercises.length} exercises. Log three sets of the same exercise in Workouts to unlock a personal estimate.`;
    if (el('past-clear')) {
      el('past-clear').disabled = !model.imported;
      el('past-status').textContent = (model.imported || 0) + ' imported sets in this account.';
    }
    if (model.pending?.length) {
      el('model-source').textContent +=
        ' Next up · ' +
        model.pending
          .slice(0, 3)
          .map((x) => x.name + ' needs ' + x.needed + ' more set' + (x.needed === 1 ? '' : 's'))
          .join(' · ') +
        '.';
    } else if (!model.personal) el('model-source').textContent += ' Public estimates describe other lifters.';
    const checks = model.checks;
    if (checks?.total)
      el('model-source').textContent +=
        ` Personal check · ${checks.scored}/${checks.total} new sets covered by earlier days.` +
        (checks.scored
          ? ` ${checks.hits} within two reps. Average error ${checks.mae} reps.`
          : ' Log the same movement on another day to compare.');
    // # Exercise search — keep the server's exercise names as exact lookup keys
    exercise.replaceChildren();
    for (const item of model.exercises) {
      const option = document.createElement('option');
      option.value = item.name;
      option.textContent = item.name;
      exercise.append(option);
    }

    // # Rep predictor — reset ranges when the exercise changes
    function reset() {
      // # Read the selected movement’s recorded limits
      const x = model.exercises.find((x) => x.name === exercise.value);
      if (!x) return;
      weight.min = 0;
      weight.max = x.maxWeight;
      weight.value = '';
      rpe.value = '';
      updateEffort();
      invalidateEstimate();
      el('ml-detail').textContent = 'Enter a weight to start.';
    }
    // # Rep estimate — clear the previous number when an input changes
    function clearEstimate() {
      invalidateEstimate();
      el('ml-detail').textContent = 'Select Estimate repetitions to see your result.';
    }
    // # Mixed histories — only request effort when the load supports it.
    function updateEffort() {
      const x = model.exercises.find((item) => item.name === exercise.value);
      if (!x) return;
      const kg = Number(weight.value);
      const weightOnly =
        x.hasEffort === false ||
        (weight.value !== '' &&
          kg <= x.weightOnlyMax &&
          !x.effortRanges.some(([min, max]) => kg >= min && kg <= max));
      rpe.closest('.setting-row').hidden = weightOnly;
      rpe.disabled = weightOnly;
      rpe.required = !weightOnly;
      if (weightOnly) rpe.value = '';
      const hint = weightOnly
        ? 'Weight only. No rated sets cover this load.'
        : x.weightOnlyMax >= 0
          ? 'RPE 1–10. If no history covers both inputs, the estimate may use weight alone.'
          : 'RPE 1–10';
      el('ml-range').textContent = `Weight 0–${x.maxWeight} kg · ${hint}`;
    }
    weight.oninput = () => {
      updateEffort();
      clearEstimate();
    };
    rpe.oninput = clearEstimate;
    exercise.onchange = reset;
    reset();
    button.disabled = false;

    // # Rep predictor — request and display the estimate
    el('predict-form').onsubmit = async (e) => {
      e.preventDefault();
      const ticket = ++estimateVersion;
      button.disabled = true;
      try {
        const result = await api('/api/model/predict', {
          method: 'POST',
          body: JSON.stringify({
            exercise: exercise.value,
            weight: Number(weight.value),
            rpe: rpe.disabled ? undefined : Number(rpe.value),
          }),
        });
        if (ticket !== estimateVersion) return;
        // # Rep predictor — explain gaps in weight or effort history
        const warnings = [];
        if (result.belowRecordedWeight) {
          warnings.push(`The lightest recorded set was ${result.lowestRecordedKg} kg.`);
        }
        // # Weight-only KNN — disclose when the log cannot support effort matching
        if (result.weightOnly) {
          const match = result.nearestGap
            ? `Closest load was ${result.nearestGap} kg away.`
            : 'Exact load match.';
          el('ml-result').textContent = '≈ ' + result.estimatedReps;
          el('ml-detail').textContent = [
            'Low confidence. Weight-only estimate. Median reps at similar loads.',
            result.rpeIgnored
              ? 'No history covered both inputs. Your RPE was not used.'
              : 'No rated sets cover this load.',
            ...warnings,
            match,
            result.observedReps
              ? 'Observed reps ' +
                result.observedReps.join('–') +
                ' across ' +
                result.matchingDays +
                ' training day(s).'
              : '',
            `${result.neighborsUsed} set(s)${result.latestMatchingDay ? ' on the most recent matching day' : ''} from ${result.source}.`,
          ].join(' ');
          return;
        }
        if (result.outsideRecordedRpe) {
          const [low, high] = result.recordedRpe;
          warnings.push(
            low === high
              ? `All recorded sets were at RPE ${low}.`
              : `Recorded effort ranged from RPE ${low} to ${high}.`,
          );
        }
        if (warnings.length) {
          el('ml-result').textContent = '≈ ' + result.estimatedReps;
          el('ml-detail').textContent = 'Low confidence. ' + warnings.join(' ');
          return;
        }
        el('ml-result').textContent = result.wholeReps ?? result.estimatedReps;
        el('ml-detail').textContent =
          `${result.wholeReps != null ? 'Raw estimate ' + result.estimatedReps + ' reps. ' : ''}Blends ${result.neighborsUsed} nearby sets with the trend across ${result.exerciseRecords} sets.${result.rollingMedian ? ' Uses weighted medians.' : ''}${result.recencyWeighted ? ' Recent training days count more.' : ''} ${result.source}.${result.profileWeighted ? ' Weighted by similar past measurements.' : ''}`;
      } catch (err) {
        if (ticket !== estimateVersion) return;
        el('ml-result').textContent = '—';
        el('ml-detail').textContent = err.message;
      } finally {
        if (ticket === estimateVersion) button.disabled = false;
      }
    };
  } catch (err) {
    if (catalogue === catalogueVersion) el('model-source').textContent = err.message;
  }
}
loadPredictor();
const saveHistory = document.getElementById('past-save');
if (saveHistory) {
  const clear = document.getElementById('past-clear'),
    file = document.getElementById('past-file'),
    status = document.getElementById('past-status');
  async function change(remove) {
    const selected = file.files?.[0];
    if (!remove && (!selected || selected.size > 500000)) {
      status.textContent = 'Select a CSV up to 500 KB.';
      return;
    }
    if (
      !clear.disabled &&
      !window.confirm(remove ? 'Remove imported sets?' : 'Replace previous imported sets?')
    )
      return;
    const previous = clear.disabled;
    clear.disabled = saveHistory.disabled = true;
    try {
      await api(
        '/api/model/history',
        remove
          ? { method: 'DELETE' }
          : { method: 'PUT', body: JSON.stringify({ csv: await selected.text() }) },
      );
      file.value = '';
      await loadPredictor();
    } catch (error) {
      status.textContent = error.message;
      clear.disabled = previous;
    } finally {
      saveHistory.disabled = false;
    }
  }
  saveHistory.onclick = () => change(false);
  clear.onclick = () => change(true);
}
// # Clear the old estimate when profile measurements change
window.addEventListener('fitness-profile-saved', () => {
  invalidateEstimate();
  document.getElementById('ml-detail').textContent = 'Profile updated. Run a new estimate.';
});
