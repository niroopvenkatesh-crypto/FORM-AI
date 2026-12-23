// # Workout planner — strength and timed exercise catalogues
'use strict';

// Supplement the existing strength filter with explicit requirements for
// movements whose source category or "other" equipment tag was too broad.
const source = new Map(require('../../data/exercises.json').map((e) => [e.id, e]));
const levels = ['beginner', 'intermediate', 'expert'];

// # Strength exercises — extra equipment requirements
const extraStrength = {
  Ab_Roller: ['ab wheel'],
  'Band_Assisted_Pull-Up': ['bands', 'pull-up bar'],
  Bodyweight_Mid_Row: ['pull-up bar'],
  'Dips_-_Chest_Version': ['parallel bars'],
  Front_Plate_Raise: ['weight plates'],
  Inverted_Row: ['rack', 'barbell'],
  Inverted_Row_with_Straps: ['anchored suspension straps'],
  Knee_Hip_Raise_On_Parallel_Bars: ['vertical knee raise station'],
  Parallel_Bar_Dip: ['parallel bars'],
  Plate_Twist: ['weight plates'],
  Push_Up_to_Side_Plank: [],
  Reverse_Plate_Curls: ['weight plates'],
  Seated_Band_Hamstring_Curl: ['bands', 'bench', 'band anchor'],
  Standing_Olympic_Plate_Hand_Squeeze: ['weight plates'],
  Suspended_Fallout: ['anchored suspension straps'],
  'Suspended_Push-Up': ['anchored suspension straps'],
  Suspended_Reverse_Crunch: ['anchored suspension straps'],
  Suspended_Row: ['anchored suspension straps'],
  Suspended_Split_Squat: ['anchored suspension straps'],
  Svend_Press: ['weight plates'],
  Trap_Bar_Deadlift: ['trap bar'],
  Barbell_Glute_Bridge: ['barbell'],
  Barbell_Hip_Thrust: ['barbell', 'bench'],
  Dumbbell_Floor_Press: ['dumbbell'],
  Floor_Press: ['rack', 'barbell'],
  Hip_Lift_with_Band: ['bands', 'rack'],
  Rack_Pulls: ['barbell', 'rack'],
  Sumo_Deadlift: ['barbell'],
};
// # Attach extra gear requirements to strength movements
const strength = Object.entries(extraStrength).map(([id, gear]) => {
  const e = source.get(id);
  return {
    id,
    gear,
    name: e.name,
    level: e.level,
    muscle: e.primaryMuscles[0],
    secondary: e.secondaryMuscles,
    steps: e.instructions,
  };
});
const timedOptions = [];

// # Catalogue — add a group of timed activities
function include(kind, ids, gear = [], manual = false) {
  for (const id of ids.split(/\s+/).filter(Boolean)) {
    const { name, level, instructions } = source.get(id);
    timedOptions.push({
      id,
      name,
      kind,
      level,
      gear,
      manual,
      instructions,
    });
  }
}

// # Cardio options
include('Cardio', 'Shadow_Boxing');
include('Cardio', 'Walking_Treadmill', ['treadmill']);
include('Cardio', 'Bicycling_Stationary', ['stationary bike']);
include('Cardio', 'Recumbent_Bike', ['recumbent bike']);
include('Cardio', 'Elliptical_Trainer', ['elliptical']);
include('Cardio', 'Rowing_Stationary', ['rowing machine']);
include('Cardio', 'Fan_Bike', ['fan bike']);
// Higher-impact or specialised options are by explicit selection only.
include('Cardio', 'Jumping_Jacks Burpees Mountain_Climbers', [], true);
include('Cardio', 'Rope_Jumping', ['jump rope'], true);
include('Cardio', 'Jogging_Treadmill Running_Treadmill', ['treadmill'], true);
include('Cardio', 'Stairmaster', ['stair climber'], true);
include('Cardio', 'Step_Mill', ['step mill'], true);

// # Mobility options
include(
  'Mobility',
  `Arm_Circles Elbow_Circles Wrist_Circles Shoulder_Raise
 Dynamic_Back_Stretch Dynamic_Chest_Stretch Hip_Circles_prone Cat_Stretch
 Standing_Pelvic_Tilt`,
);
include('Mobility', 'Front_Leg_Raises Side_Leg_Raises Standing_Hip_Circles', ['stable chair']);
include('Mobility', 'Torso_Rotation', ['exercise ball']);
include(
  'Mobility',
  'Inchworm Crossover_Reverse_Lunge Pelvic_Tilt_Into_Bridge Worlds_Greatest_Stretch',
  [],
  true,
);

// # Flexibility options
include(
  'Flexibility',
  `90_90_Hamstring Ankle_On_The_Knee Childs_Pose Elbows_Back
 Hug_Knees_To_Chest Kneeling_Forearm_Stretch Kneeling_Hip_Flexor
 Leg-Up_Hamstring_Stretch Middle_Back_Stretch On_Your_Side_Quad_Stretch
 One_Knee_To_Chest Overhead_Stretch Runners_Stretch Seated_Floor_Hamstring_Stretch
 Seated_Overhead_Stretch Shoulder_Stretch Side-Lying_Floor_Stretch Side_Lying_Groin_Stretch
 Side_Wrist_Pull Standing_Biceps_Stretch Standing_Hip_Flexors Standing_Lateral_Stretch
 Standing_Soleus_And_Achilles_Stretch Tricep_Side_Stretch Triceps_Stretch
 Upper_Back_Stretch Upward_Stretch`,
);
include(
  'Flexibility',
  'Chair_Leg_Extended_Stretch Chair_Lower_Back_Stretch Chair_Upper_Body_Stretch Spinal_Stretch',
  ['stable chair'],
);
include('Flexibility', 'Chest_Stretch_on_Stability_Ball Hug_A_Ball', ['exercise ball']);
include('Flexibility', 'All_Fours_Quad_Stretch Dancers_Stretch Groin_and_Back_Stretch', [], true);
// # Collect distinct equipment choices
const gear = [...new Set([...strength, ...timedOptions].flatMap((x) => x.gear))];
// # Require appropriate experience and all listed gear
const compatible = (e, p) =>
  levels.indexOf(e.level) <= levels.indexOf(p.level) && e.gear.every((key) => p.gear.includes(key));

module.exports = {
  strength,
  timedOptions,
  gear,
  compatible,
};
