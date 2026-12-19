// access.js: who may see and manage a hotel's record. Staff in the group chat are NOT users: they never sign in.
// Users are the manager and the people the manager authorises. One hotel never sees another's data.

export const APP_ROLES = {
  owner: { label: 'Owner', can: ['view', 'manage', 'approve', 'settings', 'users'] },
  manager: { label: 'Manager', can: ['view', 'manage', 'approve', 'settings'] },
  supervisor: { label: 'Supervisor', can: ['view', 'manage'] }, // runs one or more departments
  viewer: { label: 'View only', can: ['view'] },
};

// user: { id, hotelId, role, departments?: [...] }  (departments limits a supervisor)
export function can(user, hotelId, action, { department = null } = {}) {
  if (!user || !hotelId || user.hotelId !== hotelId) return false;
  const role = APP_ROLES[user.role];
  if (!role || !role.can.includes(action)) return false;
  if (user.role === 'supervisor' && action === 'manage' && department && user.departments?.length) {
    return user.departments.includes(department);
  }
  return true;
}

// Filter rows to one hotel. Anything without a hotelId, or with another hotel's id, is dropped.
export function scopeToHotel(rows, hotelId) {
  if (!hotelId) return [];
  return (rows || []).filter((r) => r && r.hotelId === hotelId);
}

// The one door for reading a hotel's record: refuses outright for a user of another hotel.
export function readHotel(user, state) {
  if (!can(user, state.hotelId, 'view')) throw new Error('not authorised for this hotel');
  return state;
}

export function grant(users, actor, { id, name, email, role, departments }, hotelId) {
  if (!can(actor, hotelId, 'users')) throw new Error('only the owner can grant access');
  if (!APP_ROLES[role]) throw new Error('unknown role ' + role);
  if (role === 'owner') throw new Error('there is one owner per hotel');
  const u = { id, name, email, role, hotelId, departments: departments || [] };
  return [...users.filter((x) => x.id !== id), u];
}

export function revoke(users, actor, userId, hotelId) {
  if (!can(actor, hotelId, 'users')) throw new Error('only the owner can remove access');
  const target = users.find((u) => u.id === userId);
  if (target?.role === 'owner') throw new Error('the owner cannot be removed');
  return users.filter((u) => u.id !== userId);
}
