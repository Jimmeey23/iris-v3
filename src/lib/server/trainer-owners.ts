import type { PoolClient } from "pg";
import { asSystem } from "@/lib/server/db";
import type { StaffMember } from "@/lib/iris/trainer-routing";

/** Active staff with their reporting manager and whether their login is an admin. Needs full access. */
export async function readStaff(c: PoolClient): Promise<StaffMember[]> {
  const { rows } = await c.query(
    `select e.id, e.name, e.department_code, e.reporting_manager,
            exists (select 1 from iris.users u where u.employee_id = e.id and u.role = 'admin' and u.is_active is not false) as is_admin
       from iris.employees e
      where e.is_active`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, departmentCode: r.department_code, reportingManager: r.reporting_manager, isAdmin: r.is_admin }));
}

export const loadStaff = (): Promise<StaffMember[]> => asSystem(readStaff);
