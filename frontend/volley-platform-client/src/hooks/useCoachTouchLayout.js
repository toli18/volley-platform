import useMediaQuery from "../utils/useMediaQuery";
import { COACH_TOUCH_LAYOUT_QUERY } from "../navigation/coachTouchLayout";

export default function useCoachTouchLayout() {
  return useMediaQuery(COACH_TOUCH_LAYOUT_QUERY);
}
