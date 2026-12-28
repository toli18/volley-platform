import useCoachTouchLayout from "./useCoachTouchLayout";
import useNavRoles from "../navigation/useNavRoles";
import { isCoachForeignChromePath } from "../navigation/coachMobileChrome";

export default function useCoachMobileForeignChrome(pathname, search = "") {
  const isTouchLayout = useCoachTouchLayout();
  const { isCoachUser, isAdminUser } = useNavRoles();
  return isTouchLayout && (isCoachUser || isAdminUser) && isCoachForeignChromePath(pathname, search);
}
