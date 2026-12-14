import api from './api';

type Permissions = { attendance: boolean; inventory: boolean; fees: boolean; uniforms: boolean; members: boolean };
export const updateUserPermissions = async (userId: string, permissions: Permissions) =>
    (await api.put('/admin/update-permissions', { user_id: userId, permissions })).data;
export const assignTag = async (userId: string, tag: string) =>
    (await api.post('/admin/assign-tag', { user_id: userId, tag })).data;
export const assignBadge = async (userId: string, badge: string) =>
    (await api.post('/admin/assign-badge', { user_id: userId, badge })).data;
export const deleteUser = async (userId: string) =>
    (await api.delete(`/admin/delete-user/${encodeURIComponent(userId)}`)).data;
export const getUserProfile = async (userId: string) =>
    (await api.get(`/admin/user-profile/${encodeURIComponent(userId)}`)).data;
