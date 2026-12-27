import { findPolicyProblems, SCORE_COMPONENTS, type RecommendationPolicy, type ScoreComponent } from "@iuno/domain/scoring";

export type Variant = Readonly<{ component: ScoreComponent; /** Percentage points more or less than now. */ points: number; policy: RecommendationPolicy }>;

const signed = (points: number) => points > 0 ? `+${points}` : String(points);

/** Gives one component more or less weight and takes it from the others, each by its own size. */
export function shiftWeight(policy: RecommendationPolicy, component: ScoreComponent, points: number): RecommendationPolicy {
  const others = SCORE_COMPONENTS.filter((name) => name !== component);
  const own = policy.weights[component] + points;
  if (own < 0 || own > 100) throw new RangeError(`${component} cannot weigh ${own}`);
  const rest = others.reduce((total, name) => total + policy.weights[name], 0);
  const exact = others.map((name) => ({ name, share: (100 - own) * policy.weights[name] / rest }));
  const weights = Object.fromEntries([[component, own], ...exact.map(({ name, share }) => [name, Math.floor(share)])]) as Record<ScoreComponent, number>;
  // What rounding down left over goes to whoever lost the most by it.
  let left = 100 - SCORE_COMPONENTS.reduce((total, name) => total + weights[name], 0);
  for (const { name } of exact.sort((one, other) => (other.share % 1) - (one.share % 1) || (one.name < other.name ? -1 : 1))) {
    if (left === 0) break;
    weights[name] += 1;
    left -= 1;
  }
  return { ...policy, version: `${policy.version}-${component}${signed(points)}`, weights };
}

/** Every component a bit heavier and a bit lighter. Those that no policy may be are kept apart, with the reason. */
export function listVariants(policy: RecommendationPolicy, steps: readonly number[]): Readonly<{ variants: readonly Variant[]; refused: readonly Readonly<{ component: ScoreComponent; points: number; problems: readonly string[] }>[] }> {
  const variants: Variant[] = [];
  const refused: { component: ScoreComponent; points: number; problems: string[] }[] = [];
  for (const component of SCORE_COMPONENTS) {
    for (const points of steps) {
      if (policy.weights[component] + points < 0) { refused.push({ component, points, problems: ["a weight below zero"] }); continue; }
      const shifted = shiftWeight(policy, component, points);
      const problems = findPolicyProblems(shifted);
      if (problems.length === 0) variants.push({ component, points, policy: shifted });
      else refused.push({ component, points, problems });
    }
  }
  return { variants, refused };
}
