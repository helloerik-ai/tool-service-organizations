import type { JsonValue } from '@helloerik-ai/tool-service-runtime';
import { ToolExecutionError, type ToolHandler } from './app.js';
import { DelegatedErikApiError } from './erik-api.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@,;<>()"]{1,64}@[^\s@,;<>()"]{1,185}\.[^\s@,;<>()"]{2,}$/;
const STATUSES = new Set(['preparing', 'sent', 'failed', 'expired', 'claimed']);
const MAX_MEMBERS = 200;

function invalidArguments(): never {
    throw new ToolExecutionError('invalid_arguments', 'The tool arguments are invalid.', 'not-started', 400);
}

function exactArguments(value: Record<string, JsonValue>, allowed: readonly string[], required: readonly string[] = []): void {
    const keys = Object.keys(value);
    if (keys.some(key => !allowed.includes(key)) || required.some(key => !keys.includes(key))) invalidArguments();
}

function record(value: unknown): Record<string, unknown> {
    if (!value || Array.isArray(value) || typeof value !== 'object'
        || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
        throw new ToolExecutionError('invalid_api_response', 'Erik returned an invalid response.', 'unknown', 502);
    }
    return value as Record<string, unknown>;
}

function boundedString(value: unknown, maxLength: number): string {
    if (typeof value !== 'string' || !value || value.length > maxLength) {
        throw new ToolExecutionError('invalid_api_response', 'Erik returned an invalid response.', 'unknown', 502);
    }
    return value;
}

function memberId(value: unknown, argument = false): string {
    if (typeof value !== 'string' || !UUID.test(value)) {
        if (argument) invalidArguments();
        throw new ToolExecutionError('invalid_api_response', 'Erik returned an invalid response.', 'unknown', 502);
    }
    return value;
}

function role(value: unknown, argument = false): 'admin' | 'member' {
    if (value !== 'admin' && value !== 'member') {
        if (argument) invalidArguments();
        throw new ToolExecutionError('invalid_api_response', 'Erik returned an invalid response.', 'unknown', 502);
    }
    return value;
}

function safeMember(value: unknown): Record<string, JsonValue> {
    const source = record(value);
    const email = boundedString(source.email, 254);
    const status = boundedString(source.status, 20);
    if (!EMAIL.test(email) || !STATUSES.has(status)) {
        throw new ToolExecutionError('invalid_api_response', 'Erik returned an invalid response.', 'unknown', 502);
    }
    let expiresAt: string | undefined;
    if (source.expiresAt !== undefined) {
        expiresAt = boundedString(source.expiresAt, 40);
        const parsed = new Date(expiresAt);
        if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== expiresAt) {
            throw new ToolExecutionError('invalid_api_response', 'Erik returned an invalid response.', 'unknown', 502);
        }
    }
    return {
        id: memberId(source.id),
        email,
        ...(source.name !== undefined && { name: boundedString(source.name, 100) }),
        role: role(source.role),
        status,
        ...(expiresAt && { expiresAt }),
    };
}

function emailArgument(value: unknown): string {
    if (typeof value !== 'string') invalidArguments();
    const normalized = value.trim().toLowerCase();
    if (normalized.length > 254 || !EMAIL.test(normalized)) invalidArguments();
    return normalized;
}

async function members(context: Parameters<ToolHandler>[1]): Promise<Record<string, JsonValue>[]> {
    const result = await context.erik.request({ method: 'GET', path: '/api/members' });
    if (!Array.isArray(result) || result.length > MAX_MEMBERS) {
        throw new ToolExecutionError('invalid_api_response', 'Erik returned an invalid response.', 'unknown', 502);
    }
    return result.map(safeMember);
}

export const listOrganizationMembers: ToolHandler = async (argumentsValue, context) => {
    exactArguments(argumentsValue, []);
    return { members: await members(context) };
};

export const inviteOrganizationMember: ToolHandler = async (argumentsValue, context) => {
    exactArguments(argumentsValue, ['email', 'role'], ['email']);
    const requestedRole = argumentsValue.role === undefined ? 'member' : role(argumentsValue.role, true);
    return { member: safeMember(await context.erik.request({
        method: 'POST', path: '/api/members',
        body: { email: emailArgument(argumentsValue.email), role: requestedRole, requestId: context.invocation.invocationId },
    })) };
};

export const resendMemberInvitation: ToolHandler = async (argumentsValue, context) => {
    exactArguments(argumentsValue, ['memberId'], ['memberId']);
    const id = memberId(argumentsValue.memberId, true);
    return { member: safeMember(await context.erik.request({
        method: 'POST', path: `/api/members/${encodeURIComponent(id)}/resend`,
        body: { requestId: context.invocation.invocationId },
    })) };
};

export const changeMemberRole: ToolHandler = async (argumentsValue, context) => {
    exactArguments(argumentsValue, ['memberId', 'role'], ['memberId', 'role']);
    const id = memberId(argumentsValue.memberId, true);
    const requestedRole = role(argumentsValue.role, true);
    try {
        return { member: safeMember(await context.erik.request({
            method: 'PATCH', path: `/api/members/${encodeURIComponent(id)}`,
            body: { role: requestedRole, requestId: context.invocation.invocationId },
        })) };
    } catch (error) {
        if (!(error instanceof DelegatedErikApiError) || error.outcome !== 'unknown') throw error;
        const current = (await members(context)).find(item => item.id === id);
        if (current?.role === requestedRole) return { member: current };
        throw new ToolExecutionError('outcome_unknown', 'The Erik API operation may have completed.', 'unknown', 502);
    }
};

export const removeOrganizationMember: ToolHandler = async (argumentsValue, context) => {
    exactArguments(argumentsValue, ['memberId'], ['memberId']);
    const id = memberId(argumentsValue.memberId, true);
    try {
        const result = record(await context.erik.request({
            method: 'DELETE', path: `/api/members/${encodeURIComponent(id)}`,
            body: { requestId: context.invocation.invocationId },
        }));
        if (result.removed !== true) {
            throw new ToolExecutionError('invalid_api_response', 'Erik returned an invalid response.', 'unknown', 502);
        }
    } catch (error) {
        if (!(error instanceof DelegatedErikApiError) || error.outcome !== 'unknown') throw error;
        if ((await members(context)).some(item => item.id === id)) {
            throw new ToolExecutionError('outcome_unknown', 'The Erik API operation may have completed.', 'unknown', 502);
        }
    }
    return { removed: true, memberId: id };
};
