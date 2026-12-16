import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOOL_SERVICE_HEADERS, toolServiceInvocationPath } from '@helloerik-ai/tool-service-runtime';
import { createToolServiceApp } from '../src/app.js';
import { manifest } from '../src/manifest.js';
import {
    changeMemberRole, inviteOrganizationMember, listOrganizationMembers, removeOrganizationMember, resendMemberInvitation,
} from '../src/organizations.js';
import { claimResponse, invocationHeaders, withServer } from './harness.js';

const MEMBER_ID = '123e4567-e89b-42d3-a456-426614174000';
const tools = {
    list_organization_members: listOrganizationMembers,
    invite_organization_member: inviteOrganizationMember,
    resend_member_invitation: resendMemberInvitation,
    change_member_role: changeMemberRole,
    remove_organization_member: removeOrganizationMember,
};

function tool(name: keyof typeof tools) {
    return manifest.tools.find(item => item.name === name)!;
}

function app(fetcher: typeof fetch) {
    return createToolServiceApp({
        apiUrl: 'http://127.0.0.1:3001', buildCommit: 'development', manifest,
        registration: () => undefined, tools, fetcher,
    });
}

function fetcherFor(name: keyof typeof tools, respond: (url: URL, init?: RequestInit) => Response | Promise<Response>): typeof fetch {
    return async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input.toString());
        if (url.pathname === '/api/tool-service/invocation/claim') return claimResponse(tool(name).api, init, name);
        return respond(url, init);
    };
}

async function invoke(origin: string, name: keyof typeof tools, argumentsValue: unknown): Promise<Response> {
    return fetch(`${origin}${toolServiceInvocationPath(name)}`, {
        method: 'POST',
        headers: invocationHeaders({ [TOOL_SERVICE_HEADERS.tool]: name }),
        body: JSON.stringify(argumentsValue),
    });
}

function member(overrides: Record<string, unknown> = {}) {
    return {
        id: MEMBER_ID,
        email: 'person@example.test',
        name: 'Person',
        role: 'member',
        status: 'sent',
        mine: false,
        expiresAt: '2026-12-18T10:00:00.000Z',
        ...overrides,
    };
}

test('manifest exposes exactly five current-organization tools and no caller-selected identity', () => {
    assert.deepEqual(manifest.tools.map(item => item.name), Object.keys(tools));
    assert.deepEqual(Object.fromEntries(manifest.tools.map(item => [item.name, item.api])), {
        list_organization_members: [{ method: 'GET', path: '/api/members' }],
        invite_organization_member: [{ method: 'POST', path: '/api/members' }],
        resend_member_invitation: [{ method: 'POST', path: '/api/members/{memberId}/resend' }],
        change_member_role: [
            { method: 'GET', path: '/api/members' },
            { method: 'PATCH', path: '/api/members/{memberId}' },
        ],
        remove_organization_member: [
            { method: 'DELETE', path: '/api/members/{memberId}' },
            { method: 'GET', path: '/api/members' },
        ],
    });
    for (const item of manifest.tools) {
        const properties = item.inputSchema.properties as Record<string, unknown>;
        for (const forbidden of ['organizationId', 'orgId', 'actorId', 'scope', 'requestId', 'accountId']) {
            assert.equal(properties[forbidden], undefined, `${item.name} must not accept ${forbidden}`);
        }
    }
});

test('lists only bounded safe member-row details', async () => {
    const fetcher = fetcherFor('list_organization_members', () => Response.json([
        { ...member(), userId: 'private-account', requestId: 'private-request', flowId: 'private-flow', choice: 'private' },
    ]));
    await withServer(app(fetcher), async origin => {
        const response = await invoke(origin, 'list_organization_members', {});
        const text = await response.text();
        assert.equal(response.status, 200);
        assert.deepEqual(JSON.parse(text), { result: { members: [{
            id: MEMBER_ID, email: 'person@example.test', name: 'Person', role: 'member', status: 'sent',
            expiresAt: '2026-12-18T10:00:00.000Z',
        }] } });
        assert.doesNotMatch(text, /mine|userId|requestId|flowId|choice|private/);
    });
});

test('mutations use exact routes and bind the invocation id without accepting identity arguments', async () => {
    const observed: { method: string | undefined; path: string; body: unknown }[] = [];
    for (const [name, args, expectedMethod, expectedPath, result] of [
        ['invite_organization_member', { email: ' Person@Example.test ', role: 'admin' }, 'POST', '/api/members', member({ email: 'person@example.test', role: 'admin' })],
        ['resend_member_invitation', { memberId: MEMBER_ID }, 'POST', `/api/members/${MEMBER_ID}/resend`, member()],
        ['change_member_role', { memberId: MEMBER_ID, role: 'admin' }, 'PATCH', `/api/members/${MEMBER_ID}`, member({ role: 'admin' })],
        ['remove_organization_member', { memberId: MEMBER_ID }, 'DELETE', `/api/members/${MEMBER_ID}`, { removed: true }],
    ] as const) {
        const fetcher = fetcherFor(name, (url, init) => {
            observed.push({ method: init?.method, path: url.pathname, body: JSON.parse(String(init?.body)) });
            return Response.json(result, { status: name === 'invite_organization_member' ? 201 : 200 });
        });
        await withServer(app(fetcher), async origin => {
            const response = await invoke(origin, name, args);
            assert.equal(response.status, 200);
        });
        const call = observed.at(-1)!;
        assert.equal(call.method, expectedMethod);
        assert.equal(call.path, expectedPath);
        assert.equal((call.body as Record<string, unknown>).requestId, 'invocation-1');
    }
    assert.deepEqual(observed[0]!.body, { email: 'person@example.test', role: 'admin', requestId: 'invocation-1' });
    assert.deepEqual(observed[2]!.body, { role: 'admin', requestId: 'invocation-1' });
});

test('invalid arguments are refused before API dispatch', async () => {
    let apiCalls = 0;
    const fetcher = fetcherFor('invite_organization_member', () => {
        apiCalls += 1;
        return Response.json(member());
    });
    await withServer(app(fetcher), async origin => {
        assert.equal((await invoke(origin, 'invite_organization_member', {
            email: 'person@example.test', organizationId: 'other',
        })).status, 400);
        assert.equal((await invoke(origin, 'invite_organization_member', { email: 'not-an-email' })).status, 400);
    });
    const removeFetcher = fetcherFor('remove_organization_member', () => {
        apiCalls += 1;
        return Response.json({ removed: true });
    });
    await withServer(app(removeFetcher), async origin => {
        assert.equal((await invoke(origin, 'remove_organization_member', { memberId: '../../foreign' })).status, 400);
    });
    assert.equal(apiCalls, 0);
});

test('ordinary-member, unknown-row, and cross-organization refusals expose no private detail', async () => {
    for (const status of [401, 403, 404]) {
        const fetcher = fetcherFor('remove_organization_member', () =>
            new Response('PRIVATE ACCOUNT OR ORGANIZATION DETAIL', { status }));
        await withServer(app(fetcher), async origin => {
            const response = await invoke(origin, 'remove_organization_member', { memberId: MEMBER_ID });
            const text = await response.text();
            assert.equal(response.status, status);
            assert.match(text, /api_refused/);
            assert.doesNotMatch(text, /PRIVATE|ACCOUNT|ORGANIZATION/);
        });
    }
});

test('uncertain role and removal outcomes succeed only when a safe member list proves completion', async () => {
    const rolePaths: string[] = [];
    const roleFetcher = fetcherFor('change_member_role', url => {
        rolePaths.push(url.pathname);
        if (url.pathname !== '/api/members') throw new Error('response lost after dispatch');
        return Response.json([member({ role: 'admin' })]);
    });
    await withServer(app(roleFetcher), async origin => {
        assert.equal((await invoke(origin, 'change_member_role', { memberId: MEMBER_ID, role: 'admin' })).status, 200);
    });
    assert.deepEqual(rolePaths, [`/api/members/${MEMBER_ID}`, '/api/members']);

    const removePaths: string[] = [];
    const removeFetcher = fetcherFor('remove_organization_member', url => {
        removePaths.push(url.pathname);
        if (url.pathname !== '/api/members') throw new Error('response lost after dispatch');
        return Response.json([]);
    });
    await withServer(app(removeFetcher), async origin => {
        assert.equal((await invoke(origin, 'remove_organization_member', { memberId: MEMBER_ID })).status, 200);
    });
    assert.deepEqual(removePaths, [`/api/members/${MEMBER_ID}`, '/api/members']);

    const unproved = fetcherFor('remove_organization_member', url => {
        if (url.pathname !== '/api/members') throw new Error('response lost after dispatch');
        return Response.json([member()]);
    });
    await withServer(app(unproved), async origin => {
        const response = await invoke(origin, 'remove_organization_member', { memberId: MEMBER_ID });
        assert.equal(response.status, 502);
        assert.match(await response.text(), /outcome_unknown/);
    });
});

test('invalid API projections never leak account or invitation control fields', async () => {
    for (const unsafe of [
        member({ status: 'account-exists' }),
        member({ email: 'not-an-email', userId: 'private-account' }),
        member({ expiresAt: 'tomorrow', flowId: 'private-flow' }),
    ]) {
        const fetcher = fetcherFor('invite_organization_member', () => Response.json(unsafe));
        await withServer(app(fetcher), async origin => {
            const response = await invoke(origin, 'invite_organization_member', { email: 'person@example.test' });
            const text = await response.text();
            assert.equal(response.status, 502);
            assert.doesNotMatch(text, /account-exists|private-account|private-flow|tomorrow/);
        });
    }
});
