import { parseToolServiceManifest } from '@helloerik-ai/tool-service-runtime';

const emptyInput = { type: 'object', properties: {}, additionalProperties: false } as const;
const memberIdInput = {
    type: 'object',
    properties: { memberId: { type: 'string', format: 'uuid' } },
    required: ['memberId'],
    additionalProperties: false,
} as const;
const member = {
    type: 'object',
    properties: {
        id: { type: 'string', format: 'uuid' },
        email: { type: 'string', minLength: 3, maxLength: 254 },
        name: { type: 'string', minLength: 1, maxLength: 100 },
        role: { type: 'string', enum: ['admin', 'member'] },
        status: { type: 'string', enum: ['preparing', 'sent', 'failed', 'expired', 'claimed'] },
        expiresAt: { type: 'string', maxLength: 40 },
    },
    required: ['id', 'email', 'role', 'status'],
    additionalProperties: false,
} as const;
const memberOutput = {
    type: 'object', properties: { member }, required: ['member'], additionalProperties: false,
} as const;

export const manifest = parseToolServiceManifest({
    version: 1,
    service: {
        id: 'organization-tools',
        name: 'Organization tools',
        description: 'Lists and administers membership in the current Erik organization.',
    },
    tools: [
        {
            name: 'list_organization_members',
            title: 'List organization members',
            description: 'Lists bounded membership and invitation details for the current organization.',
            inputSchema: emptyInput,
            outputSchema: {
                type: 'object', properties: { members: { type: 'array', items: member, maxItems: 200 } },
                required: ['members'], additionalProperties: false,
            },
            api: [{ method: 'GET', path: '/api/members' }],
        },
        {
            name: 'invite_organization_member',
            title: 'Invite organization member',
            description: 'Invites one email address to the current organization with the requested role. Use only after a direct user request.',
            inputSchema: {
                type: 'object',
                properties: {
                    email: { type: 'string', minLength: 3, maxLength: 254 },
                    role: { type: 'string', enum: ['admin', 'member'] },
                },
                required: ['email'], additionalProperties: false,
            },
            outputSchema: memberOutput,
            api: [{ method: 'POST', path: '/api/members' }],
        },
        {
            name: 'resend_member_invitation',
            title: 'Resend member invitation',
            description: 'Resends one current-organization member invitation. Use only after a direct user request.',
            inputSchema: memberIdInput,
            outputSchema: memberOutput,
            api: [{ method: 'POST', path: '/api/members/{memberId}/resend' }],
        },
        {
            name: 'change_member_role',
            title: 'Change member role',
            description: 'Changes one current-organization member row to administrator or member. Use only after a direct user request.',
            inputSchema: {
                type: 'object',
                properties: {
                    memberId: { type: 'string', format: 'uuid' },
                    role: { type: 'string', enum: ['admin', 'member'] },
                },
                required: ['memberId', 'role'], additionalProperties: false,
            },
            outputSchema: memberOutput,
            api: [
                { method: 'GET', path: '/api/members' },
                { method: 'PATCH', path: '/api/members/{memberId}' },
            ],
        },
        {
            name: 'remove_organization_member',
            title: 'Remove organization member',
            description: 'Removes one member row from the current organization. Use only after a direct user request.',
            inputSchema: memberIdInput,
            outputSchema: {
                type: 'object',
                properties: { removed: { const: true }, memberId: { type: 'string', format: 'uuid' } },
                required: ['removed', 'memberId'], additionalProperties: false,
            },
            api: [
                { method: 'DELETE', path: '/api/members/{memberId}' },
                { method: 'GET', path: '/api/members' },
            ],
        },
    ],
});
