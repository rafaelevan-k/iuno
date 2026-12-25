import { Glints } from "@/components/sea";
import { Stars } from "@/components/sky";
import { useGoals } from "@/lib/queries/goals";
import { Greeting } from "./greeting";
import { MainGoal, mainGoalOf, shareOf } from "./main-goal";
import styles from "./scene.module.css";
import { PortfolioValue } from "./value";

/** As strong as the moon is full. */
function GoalGlints() {
  const goal = mainGoalOf(useGoals().data);
  return goal !== undefined && <Glints className={styles.glints} style={{ opacity: 0.12 + 0.4 * shareOf(goal) }} />;
}

/** What it is all about, before anything else: what there is now, and how far that is from the goal. */
export function Scene({ headingRef }: { headingRef: React.Ref<HTMLHeadingElement> }) {
  return (
    <div data-sky className={styles.scene}>
      <Stars />
      <div className={styles.sky}>
        <div className={`${styles.greeting} ${styles.inside}`}><Greeting headingRef={headingRef} /></div>
        <PortfolioValue />
        <MainGoal />
      </div>
      <GoalGlints />
    </div>
  );
}
