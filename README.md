# Expense Approval System — Static Website

A responsive, dependency-free frontend prototype for an employee expense approval workflow, with a focus on authentication and authorization.

## Product idea

Employees submit expense claims such as travel and food. Managers review, approve, or reject requests only within their configured approval limit. Finance has visibility across all expense records.

## Prototype screens

- **Overview:** summary cards, sample spend chart, process explanation, and recent expense activity.
- **My expenses:** a sample employee claim list with search and status filters.
- **Approvals:** a manager queue showing requests within and above the configured approval limit.
- **All expenses:** an organization-wide sample expense register for the Finance role.
- **Roles & access:** a concise role and permission overview, plus an approval-limit flow.

The role selector is a **visual role preview**, not authentication. It changes which prototype screens are shown so reviewers can inspect the intended employee, manager, and finance experiences.

## Run locally

No install or build command is required.

1. Clone the repository.
2. Open index.html in a browser, or run a local static server:

       python -m http.server 8000

3. Open http://localhost:8000.

## Static prototype limitations

This branch contains presentation and local UI interactions only. It does **not**:

- Register users or verify passwords.
- Create real login sessions or issue tokens.
- Save expenses, receipts, or approval decisions.
- Enforce approval limits or authorize access to records.
- Connect to an API, database, or finance platform.

The sample data and all monetary amounts are fictional. The precise manager approval limit and any escalation route must be defined by the business before backend implementation.

## Security direction for the production application

The uploaded Team Architecture Development Plan establishes that the backend—not frontend visibility—must make authoritative authentication and authorization decisions. The production implementation should therefore:

1. Authenticate users and establish server-managed sessions.
2. Use named permissions mapped to roles instead of scattered hard-coded role checks.
3. Validate the requester, role, permission, resource ownership/scope, and approval limit on every protected operation.
4. Deny by default and apply least privilege.
5. Record security-sensitive actions in an audit trail without recording passwords, raw tokens, or other secrets.

The architecture plan proposes an Angular + TypeScript frontend and a NestJS + TypeScript modular-monolith API, with MongoDB/Mongoose for persistent records and Valkey or Redis for temporary state. OpenAPI, automated tests, and security checks are also part of that proposed toolchain. Confirm approved versions and final decisions with the team before implementation.

## Suggested future modules

- Authentication and sessions
- Users and role/permission catalogue
- Expense submissions and receipt metadata
- Approval policies and manager limits
- Finance reporting / organization-wide expense visibility
- Audit events and security monitoring

Keep backend authorization and business rules separate from UI components. A hidden menu item or disabled button must never be treated as a security boundary.
