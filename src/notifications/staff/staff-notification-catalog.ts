/**
 * Admin-app (staff) notification catalog — transcribed from the four
 * "UNAGENCY <Role> Notification System" PDFs (Dec 2026).
 * Row numbers match the PDFs: `notifyStaff({ role: "cs", row: 13 })` is CS row 13.
 * Format per line: row|title|description|context|cta|priority
 * Lines starting with "#" open a section. Placeholders use [Name] as in the PDFs.
 */

export type StaffRole = "cs" | "resource" | "admin" | "superadmin";
export type StaffPriority = "Update" | "Action" | "Attention" | "High" | "Critical";

export interface StaffNotificationTemplate {
  role: StaffRole;
  row: number;
  section: string;
  title: string;
  description: string;
  context: string;
  cta: string;
  priority: StaffPriority;
}

const CS = `
# Client Assignment & Organisation
1|New client assigned to you|You're now the CS owner for [Organisation]. Review their account, active requests and membership before connecting with the client.|[Organisation] · [Plan Name] · [ORG ID]|View Client|Action
2|Client ownership updated|[Organisation] has been reassigned to you. Review the ongoing projects and recent communication before taking over.|[Organisation] · [Previous CS] -> [Your Name]|Review Account|Action
3|Client reassigned|[Organisation] is no longer assigned to you. Their servicing ownership has been moved to [New CS].|[Organisation] · [ORG ID]|View Details|Update
4|New organisation ready|[Organisation] has been created and is ready for servicing setup.|[Organisation] · [ORG ID] · [Plan]|Open Organisation|Action
5|Client details updated|Information for [Organisation] has changed. Review the latest business, brand or contact details before continuing active work.|[Organisation] · [ORG ID]|Review Changes|Action
6|New client contact added|[Representative Name] has been added as a representative for [Organisation].|[Organisation] · [Representative Name]|View Contact|Update
7|Client contact updated|Contact information for [Representative Name] has been updated.|[Organisation] · [Representative Name]|Review Contact|Update
8|New client file uploaded|[Organisation] uploaded a new reference or business file. Review it if it impacts active work.|[Organisation] · [File Name]|View File|Action
9|Client membership active|[Organisation] is now active on the [Plan Name] plan. Applicable project and resource limits are now available.|[Organisation] · [Plan Name]|View Account|Update
10|Client plan updated|[Organisation] has moved from [Old Plan] to [New Plan]. Project and resource availability may have changed.|[Organisation] · [New Plan]|Review Plan|Action
11|Client account paused|[Organisation] is currently paused. Review active work before taking any further project action.|[Organisation] · [ORG ID]|Review Account|High
12|Client account active again|[Organisation] has been resumed. Existing project activity can continue.|[Organisation] · [ORG ID]|Open Account|Update
# New Request & Brief
13|New request needs action|A new request has arrived from [Organisation]. Review the brief and determine the execution route.|[Project Name] · [REQ ID] · [Priority]|Open Request|Action
14|New unassigned request|[Project Name] has entered the CS inbox and currently has no execution route or resource assigned.|[Organisation] · [REQ ID] · [Priority]|Review Request|Action
15|Critical request received|[Organisation] submitted a critical-priority request. Review the brief and take action immediately.|[Project Name] · [REQ ID] · Critical|Open Now|Critical
16|New brief ready for review|The client has submitted the brief for [Project Name]. Review requirements before routing the job.|[Organisation] · [Project Name] · [REQ ID]|Review Brief|Action
17|Client updated the brief|Changes were made to the brief for [Project Name]. Review the latest version before work continues.|[Organisation] · [REQ ID]|Review Changes|Action
18|Important brief change|The client changed key requirements for [Project Name]. Current execution may need to be reviewed.|[Organisation] · [REQ ID]|Review Impact|High
19|New brief attachment|The client added [File Name] to [Project Name]. Check whether it affects the current direction.|[Project Name] · [REQ ID]|View Attachment|Action
20|Brief needs clarification|[Project Name] is missing information required to proceed with routing or production.|[Organisation] · [REQ ID]|Contact Client|Action
21|Brief could not be processed|Something prevented [Project Name] from moving forward. Review the request and resolve the issue.|[Organisation] · [REQ ID]|Review Issue|High
22|Request priority updated|[Project Name] has changed from [Old Priority] to [New Priority].|[Organisation] · [REQ ID] · [New Priority]|Open Request|Update
23|Request cancelled|[Project Name] has been cancelled. Stop any pending assignment or production activity.|[Organisation] · [REQ ID]|View Request|High
24|Request reopened|[Project Name] is active again and requires CS review before work resumes.|[Organisation] · [REQ ID]|Review Request|Action
# Routing & Execution Mode
25|Creative routes ready|Execution options are ready for [Project Name]. Review the available routes and select the most suitable direction.|[Project Name] · [REQ ID]|Review Routes|Action
26|AI route ready for review|An AI-led route has been generated for [Project Name]. Review the route, confidence and recommended output.|[REQ ID] · AI Route · [Confidence]|Preview Route|Action
27|Hybrid route ready|A hybrid execution option is available for [Project Name]. Review the AI and human involvement before selection.|[REQ ID] · Hybrid|Preview Route|Action
28|Human route ready|A human-led execution route is available for [Project Name].|[REQ ID] · Human|Preview Route|Action
29|Recommended route available|UNAGENCY has identified [Route Name] as the strongest route for [Project Name]. Review before confirming.|[REQ ID] · [Route] · [Confidence]|Review Recommendation|Action
30|Route selected|[Route Name] has been selected for [Project Name]. Resource assignment is the next required action.|[REQ ID] · [Route Name]|Assign Resource|Action
31|Execution route changed|[Project Name] has moved from [Old Route] to [New Route]. Review the impact on assigned resources and production.|[REQ ID] · [New Route]|Review Route|High
32|Route needs selection|The previous route for [Project Name] is no longer active. Select a new execution direction before proceeding.|[REQ ID]|Select Route|Action
33|Routes unavailable|Creative routes could not be generated for [Project Name]. Review the brief or retry routing.|[REQ ID]|Review Issue|High
34|Route needs CS review|The suggested route for [Project Name] requires manual confirmation before assignment.|[REQ ID] · [Route]|Review Route|Action
35|Route confidence needs attention|The AI route for [Project Name] has a lower confidence score and should be reviewed before selection.|[REQ ID] · AI · [Confidence]|Review Route|Attention
# Resource Assignment
36|Resource needed|[Project Name] has a selected route but no resource assigned.|[REQ ID] · [Route] · [Priority]|Assign Resource|Action
37|Resource assigned|[Resource Name] is now assigned to [Project Name].|[Project Name] · [TASK ID] · [Resource Name]|Open Task|Update
38|Team assigned|[Count] resources are now assigned to [Project Name].|[Project Name] · [TASK ID]|View Team|Update
39|Resource changed|[Project Name] has been reassigned from [Old Resource] to [New Resource].|[TASK ID] · [New Resource]|Open Task|Action
40|Task is unassigned|[Resource Name] was removed from [Project Name]. Another resource may need to be assigned.|[TASK ID] · [Project Name]|Assign Resource|High
41|Resource assignment failed|[Resource Name] could not be assigned to [Project Name].|[TASK ID] · [Resource Name]|Try Again|High
42|Resource workload high|[Resource Name] currently has a high workload. Review capacity before assigning more work.|[Resource Name] · [Utilisation]|View Workload|Attention
43|Resource available|[Resource Name] has available capacity and can accept new work.|[Resource Name] · [Availability]|View Resource|Update
44|Assigned resource unavailable|[Resource Name] is unavailable for [Project Name]. Review the task and reassign if necessary.|[Project Name] · [TASK ID]|Reassign|High
45|Resource already assigned|[Resource Name] is already assigned to this task and cannot be assigned twice.|[TASK ID] · [Resource Name]|View Task|Attention
46|Resource limit reached|[Organisation] has reached the resource allowance available under [Plan Name].|[Organisation] · [Plan Name]|Review Plan|Attention
# Task & Production
47|New task created|A production task has been created for [Project Name].|[Project Name] · [TASK ID] · [Resource]|Open Task|Update
48|Production started|Work has started on [Project Name].|[TASK ID] · [Resource Name]|Track Task|Update
49|Task status changed|[Project Name] moved from [Old Status] to [New Status].|[TASK ID] · [New Status]|Open Task|Update
50|Resource started the task|[Resource Name] has started working on [Project Name].|[TASK ID] · [Resource Name]|Track Progress|Update
51|New production update|[Resource Name] posted an update on [Project Name].|[TASK ID] · [Project Name]|View Update|Update
52|Resource needs your input|[Resource Name] has a question regarding [Project Name]. Your response is required to keep production moving.|[TASK ID] · [Project Name]|Reply|Action
53|Task blocked|[Resource Name] marked [Project Name] as blocked. Review the issue and help resolve it.|[TASK ID] · [Priority]|Resolve Blocker|High
54|Task paused|Work on [Project Name] has been paused.|[TASK ID] · [Project Name]|Review Task|Attention
55|Task resumed|Production has resumed on [Project Name].|[TASK ID] · [Resource]|Track Progress|Update
56|Task needs attention|[Project Name] has crossed its task deadline and requires follow-up.|[TASK ID] · [Resource Name] · [Priority]|Follow Up|High
57|Turnaround at risk|[Project Name] may miss its expected turnaround. Review the current task progress.|[TASK ID] · [Project Name]|Review Progress|High
58|First draft at risk|The first draft for [Project Name] is not progressing as expected. Check with the assigned resource.|[TASK ID] · [Resource Name]|Open Task|High
# Resource Communication
59|New message from resource|[Resource Name] sent a message on [Project Name].|[TASK ID] · [Resource Name]|Open Chat|Action
60|You were mentioned|[Resource Name] mentioned you in the task conversation for [Project Name].|[TASK ID] · [Project Name]|View Message|Action
61|New task file uploaded|[Resource Name] added [File Name] to [Project Name].|[TASK ID] · [File Name]|View File|Action
62|Resource requested a call|[Resource Name] would like to discuss [Project Name].|[TASK ID] · [Resource Name]|Call Resource|Action
63|Call unsuccessful|The call with [Resource Name] could not connect.|[TASK ID] · [Resource Name]|Try Again|Attention
# Draft & CS Review
64|First draft ready|[Resource Name] submitted the first draft for [Project Name]. CS review is required.|[Project Name] · [TASK ID] · Draft 1|Review Draft|Action
65|Draft ready for review|A new draft has been submitted for [Project Name].|[TASK ID] · Draft [Version]|Review Draft|Action
66|Revised draft ready|[Resource Name] submitted an updated version of [Project Name] based on previous feedback.|[TASK ID] · Revision [Number]|Review Revision|Action
67|Feedback sent|Your feedback has been shared with [Resource Name] for [Project Name].|[TASK ID]|View Task|Update
68|Revision requested|[Project Name] has been returned to [Resource Name] with CS feedback.|[TASK ID] · Revision|Track Revision|Update
69|Draft approved internally|[Project Name] has passed CS review and is ready to be formally shared with the client.|[TASK ID] · [Project Name]|Send to Client|Action
70|Draft approval failed|[Project Name] could not be approved. Review the issue before trying again.|[TASK ID]|Review Issue|High
71|Draft incomplete|The submission for [Project Name] is missing required output files.|[TASK ID] · Draft [Version]|Request Files|High
# QC & Compliance
72|QC review required|[Project Name] requires quality or compliance review before progressing.|[TASK ID] · [Project Name]|View QC Status|Action
73|QC cleared|[Project Name] passed quality review and can continue to the next stage.|[TASK ID]|Continue|Update
74|QC issue found|Quality review found an issue in [Project Name]. Review the QC feedback before proceeding.|[TASK ID] · [Severity]|Review QC|High
75|Brand compliance issue|[Project Name] failed brand compliance review. Corrections are required before client delivery.|[TASK ID] · [Brand]|Review Issue|High
76|AI output needs review|AI-generated content for [Project Name] did not pass compliance checks.|[REQ ID] · [Route] · [Severity]|Review Output|High
77|Critical QC issue|A critical quality issue has been identified in [Project Name]. Client delivery should not proceed.|[TASK ID] · Critical|Take Action|Critical
# Client Delivery
78|Draft ready for client|[Project Name] has completed internal review and is ready for formal client delivery.|[TASK ID] · [Project Name]|Send to Client|Action
79|Draft sent for review|[Project Name] has been formally delivered to [Client Name] for review.|[REQ ID] · [Project Name]|View Delivery|Update
80|Draft was not delivered|The formal delivery for [Project Name] failed. Review the issue and resend.|[REQ ID]|Resend|High
81|Client viewed the draft|[Client Name] has opened the latest delivery for [Project Name].|[REQ ID] · Draft [Version]|View Project|Update
82|Client feedback received|[Client Name] responded to [Project Name]. Review their comments before deciding the next action.|[REQ ID] · [Project Name]|Review Feedback|Action
83|Client requested changes|[Client Name] requested revisions to [Project Name]. Review the feedback and send it to the appropriate resource.|[REQ ID] · Revision [Number]|Review Feedback|High
84|New client requirement|[Client Name] added a new requirement to [Project Name]. Review its impact before production continues.|[REQ ID]|Review Change|High
85|Client approved|[Project Name] has been approved by the client. Prepare the final delivery.|[REQ ID] · Approved|Prepare Final|Action
86|Client rejected the draft|[Project Name] was not approved. Review the client's comments and determine the next action.|[REQ ID] · [Project Name]|Review Feedback|High
87|New client message|[Client Name] sent a message regarding [Project Name].|[Organisation] · [REQ ID]|Open Chat|Action
88|Urgent client update|[Client Name] marked a new message or requirement as urgent for [Project Name].|[REQ ID] · High|Review Now|High
# Escalations
89|New escalation|An escalation has been raised for [Project Name]. Review the reason and assigned owner.|[ESC ID] · [Project Name] · [Severity]|View Escalation|High
90|Escalation assigned to you|You are now responsible for [ESC ID] related to [Project Name].|[ESC ID] · [Severity]|Take Action|High
91|Client escalation received|[Client Name] escalated an issue on [Project Name]. Immediate CS review is required.|[ESC ID] · [REQ ID] · [Severity]|Open Escalation|Critical
92|Resource raised an escalation|[Resource Name] escalated an issue affecting [Project Name].|[ESC ID] · [TASK ID]|Review Issue|High
93|QC escalation raised|QC has escalated [Project Name] due to a quality or compliance concern.|[ESC ID] · [Severity]|Review Escalation|High
94|Escalation severity increased|[ESC ID] has moved from [Old Severity] to [New Severity].|[Project Name] · [New Severity]|Review Now|Critical
95|Escalation updated|New information has been added to [ESC ID].|[Project Name] · [Status]|View Update|Update
96|Escalation ownership changed|[ESC ID] has been reassigned to [Owner Name].|[Project Name] · [Owner]|View Escalation|Action
97|Escalation resolved|[ESC ID] for [Project Name] has been resolved.|[ESC ID] · Resolved|View Resolution|Update
98|Escalations need attention|Multiple active escalations now require review across your accounts.|[Active Escalation Count]|View Escalations|Attention
99|Critical escalation load|The active escalation count has reached a critical level. Prioritise resolution immediately.|[Active Escalation Count]|Review Now|Critical
# Project & Request Status
100|Project created|[Project Name] has been created successfully from [REQ ID].|[Organisation] · [Project Name]|Open Project|Update
101|Project in production|[Project Name] has officially entered production.|[REQ ID] · [Project Name]|Track Project|Update
102|Project awaiting review|[Project Name] requires review before it can continue.|[REQ ID] · Pending Review|Review Project|Action
103|Project with client|[Project Name] is currently awaiting client action.|[REQ ID] · Client Review|View Project|Update
104|Project in revision|Revisions are now underway for [Project Name].|[REQ ID] · Revision|Track Revision|Update
105|Project paused|[Project Name] has been paused. Review the reason before further action.|[REQ ID]|View Project|Attention
106|Project resumed|Work can continue on [Project Name].|[REQ ID]|Open Project|Update
107|Completed project reopened|[Project Name] has been reopened and requires servicing action.|[REQ ID]|Review Project|Action
108|Project completed|[Project Name] has completed the full servicing workflow.|[REQ ID] · [Organisation]|View Summary|Update
# Final Delivery
109|Final files ready|Final approved assets for [Project Name] are ready for review and delivery.|[REQ ID] · [Project Name]|Review Final|Action
110|Final delivery sent|Final assets for [Project Name] have been delivered to [Client Name].|[REQ ID] · Final|View Delivery|Update
111|Final delivery failed|Final assets for [Project Name] could not be delivered successfully.|[REQ ID]|Review Issue|High
112|Final files changed|A new final version has been uploaded for [Project Name]. Review before delivery.|[REQ ID] · Final Version [Number]|Review Files|Action
# Plan & Operational Limits
113|Client project limit reached|[Organisation] has reached the project allowance for [Plan Name].|[Organisation] · [Plan]|Review Plan|Attention
114|Project cannot proceed|[Organisation]'s current plan does not allow another active project.|[Organisation] · [Plan]|View Account|High
115|Route unavailable|[Route Name] is not included in [Organisation]'s current plan.|[REQ ID] · [Plan]|View Options|Attention
116|Resource capacity reached|The current plan does not allow additional resource allocation for [Project Name].|[REQ ID] · [Plan]|Review Plan|High
117|New limits are active|[Organisation] upgraded to [New Plan]. Updated project and resource limits are now available.|[Organisation] · [New Plan]|View Account|Update
# Financial & Account Visibility
118|Client payment confirmed|Payment for [Organisation] has been successfully processed and services remain active.|[Organisation] · [Plan]|View Account|Update
119|Client payment issue|A payment for [Organisation] failed. Review the account before starting additional work.|[Organisation] · [Plan]|Review Account|High
120|Client revenue updated|Revenue information for [Organisation] has been updated on the account dashboard.|[Organisation] · [Updated Revenue]|View Account|Update
121|Project cost updated|Cost information for [Project Name] has changed.|[REQ ID] · [Project Name]|View Financials|Update
122|Project margin needs review|[Project Name] has moved outside the expected margin range. Review project cost and resource allocation.|[REQ ID] · [Organisation]|Review Financials|Attention
# Dashboard & Action Centre
123|New action waiting|[Project Name] now requires an action from Client Servicing.|[REQ ID] · [Required Action]|Open Action|Action
124|Unassigned work needs review|A new item has entered the unassigned queue.|[Project Name] · [REQ ID] · [Priority]|View Unassigned|Action
125|Your action is pending|[Project Name] cannot progress until CS completes the next action.|[TASK ID] · [Required Action]|Take Action|High
126|High-priority action|[Project Name] requires priority handling in your dashboard.|[REQ ID] · High|Open Now|High
127|Critical action required|[Project Name] requires immediate Client Servicing attention.|[REQ ID] · Critical|Take Action|Critical
`;

const RESOURCE = `
# Task Assignment & Brief
1|New task assigned to you|A new task has been assigned. Review the brief, deliverables, route and deadline before beginning work.|[Organisation] · [Project Name] · [TASK ID] · [Priority]|Open Task|Action
2|Critical task assigned|A critical-priority task has been assigned to you. Review the brief and begin with priority.|[Project Name] · [TASK ID] · Critical|Open Now|Critical
3|Task reassigned to you|You are now responsible for [Project Name]. Review the previous progress, files and CS notes before continuing.|[TASK ID] · [Previous Resource] -> [Your Name]|Review Task|Action
4|Task reassigned|[Project Name] is no longer assigned to you. Stop further work unless CS contacts you with a new instruction.|[TASK ID] · [Project Name]|View Details|Update
5|Assignment updated|The assignment details for [Project Name] have changed. Review the latest resource, route or execution information.|[TASK ID] · [Project Name]|Review Update|Attention
6|Brief ready for you|The approved working brief for [Project Name] is available. Review the requirements before starting production.|[Organisation] · [REQ ID] · [TASK ID]|View Brief|Action
7|CS updated the brief|Client Servicing has updated the working brief for [Project Name]. Review the changes before continuing.|[TASK ID] · [Project Name]|Review Changes|Attention
8|Client brief changed|The client updated the brief for [Project Name]. Review the latest requirements before progressing the task.|[REQ ID] · [TASK ID]|Review Brief|High
9|New brief file added|A new reference or attachment has been added to [Project Name]. Check whether it affects your current work.|[TASK ID] · [File Name]|View File|Attention
10|Deliverables changed|The expected outputs for [Project Name] have been updated. Review the latest deliverable list before continuing.|[TASK ID] · [Asset Type]|Review Deliverables|High
11|Execution mode updated|[Project Name] has moved to [Route] execution. Review what is expected from your role.|[REQ ID] · [TASK ID] · [Route]|Review Route|Attention
12|New brand reference added|CS added a brand, guideline or reference file for [Project Name]. Use the latest version for production.|[TASK ID] · [File Name]|Open Reference|Action
# Task Start & Production Status
13|Task ready to begin|[Project Name] has everything required for production. You can begin work.|[TASK ID] · [Project Name]|Start Task|Action
14|Task is in progress|Your work on [Project Name] is now marked as In Progress.|[TASK ID] · In Progress|Open Task|Update
15|Task status updated|[Project Name] moved from [Old Status] to [New Status].|[TASK ID] · [New Status]|View Task|Update
16|Task paused by CS|Client Servicing has paused [Project Name]. Hold production until the task is resumed or new instructions arrive.|[TASK ID] · [Project Name]|View Reason|High
17|Task resumed|Work can continue on [Project Name]. Review any new notes before restarting.|[TASK ID] · [Project Name]|Resume Work|Action
18|Task on hold|[Project Name] is temporarily on hold because a dependency or client decision is pending.|[TASK ID] · [Reason]|View Task|Attention
19|Task unblocked|The issue blocking [Project Name] has been resolved. You can continue production.|[TASK ID] · [Project Name]|Continue Work|Action
20|New task dependency|[Project Name] now depends on [Dependency]. Review it before completing your next step.|[TASK ID] · [Dependency]|View Dependency|Attention
21|Dependency cleared|The dependency affecting [Project Name] has been resolved.|[TASK ID] · [Project Name]|Continue Work|Action
22|Task cancelled|[Project Name] has been cancelled. Stop production and do not submit further drafts.|[TASK ID] · Cancelled|View Task|High
23|Task reopened|[Project Name] has been reopened and requires production action again.|[TASK ID] · [Project Name]|Review Task|Action
# Priority, Deadline & Turnaround
24|Task priority updated|[Project Name] priority changed from [Old Priority] to [New Priority].|[TASK ID] · [New Priority]|Open Task|Attention
25|Task is now high priority|[Project Name] has been raised to High priority. Recheck your work queue and adjust accordingly.|[TASK ID] · High|Review Priority|High
26|Critical priority update|[Project Name] is now Critical and requires immediate attention.|[TASK ID] · Critical|Open Now|Critical
27|Task deadline added|A deadline has been set for [Project Name]. Review the updated turnaround expectation.|[TASK ID] · [Deadline]|View Deadline|Action
28|Task deadline changed|The deadline for [Project Name] has changed from [Old Deadline] to [New Deadline].|[TASK ID] · [New Deadline]|Review Deadline|High
29|Deadline extended|The deadline for [Project Name] has been extended to [New Deadline].|[TASK ID] · [New Deadline]|Open Task|Update
30|First draft turnaround confirmed|The first-draft turnaround for [Project Name] is now confirmed. Plan production against the updated target.|[TASK ID] · [First Draft Target]|View Timeline|Action
31|First draft due soon|The first draft for [Project Name] is approaching its turnaround target. Make sure the draft is ready for CS review.|[TASK ID] · Draft 1|Open Task|High
32|Deadline approaching|[Project Name] is nearing its deadline. Review progress and flag any blocker immediately.|[TASK ID] · [Deadline]|Review Progress|High
33|Task due today|[Project Name] is due today. Complete the next required action or update CS if something is blocking delivery.|[TASK ID] · Due Today|Open Task|High
34|Task overdue|[Project Name] has crossed its deadline. Update the task status and contact CS if you are blocked.|[TASK ID] · Overdue|Update Status|Critical
35|Turnaround at risk|Current progress suggests [Project Name] may miss its expected turnaround. Inform CS and update the task.|[TASK ID] · [Project Name]|Flag Risk|High
# CS Communication & Collaboration
36|New message from CS|Client Servicing sent a new message on [Project Name].|[TASK ID] · [CS Name]|Open Chat|Action
37|CS mentioned you|[CS Name] mentioned you in the conversation for [Project Name].|[TASK ID] · [Project Name]|View Message|Action
38|CS needs your response|Client Servicing asked a question about [Project Name]. Reply so production can keep moving.|[TASK ID] · [CS Name]|Reply|High
39|New production instruction|CS added a new instruction for [Project Name]. Review it before continuing.|[TASK ID] · [Project Name]|Review Instruction|High
40|Brief clarification added|CS added clarification to [Project Name]. Review the note and update your work if required.|[TASK ID] · [Project Name]|View Clarification|Attention
41|Creative direction changed|CS changed a key direction for [Project Name]. Review the update before producing the next version.|[TASK ID] · [Project Name]|Review Direction|High
42|New CS reference file|CS uploaded [File Name] for [Project Name]. Use it as part of the current task.|[TASK ID] · [File Name]|Open File|Action
43|CS requested a call|[CS Name] wants to discuss [Project Name] with you.|[TASK ID] · [CS Name]|Call CS|Action
44|Call confirmed|Your call with [CS Name] regarding [Project Name] is confirmed.|[TASK ID] · [CS Name]|View Task|Update
45|Call did not connect|The call with [CS Name] could not connect. Try again or continue in task chat.|[TASK ID] · [CS Name]|Try Again|Attention
# Files, WIP & Draft Submission
46|File uploaded|[File Name] was uploaded successfully to [Project Name].|[TASK ID] · [File Name]|View File|Update
47|File upload failed|[File Name] could not be uploaded. Retry before submitting the task.|[TASK ID] · [File Name]|Retry Upload|High
48|Work-in-progress uploaded|Your WIP for [Project Name] is now available inside the task.|[TASK ID] · WIP|View WIP|Update
49|WIP shared with CS|Your latest work-in-progress has been shared with Client Servicing for review.|[TASK ID] · [Project Name]|Open Task|Update
50|First draft submitted|Your first draft for [Project Name] has been submitted to CS for review.|[TASK ID] · Draft 1|View Submission|Update
51|First draft not submitted|The first draft for [Project Name] could not be submitted. Retry so CS can review it.|[TASK ID] · Draft 1|Retry Submission|High
52|Draft submitted for review|Your draft for [Project Name] is now with Client Servicing.|[TASK ID] · Draft [Version]|View Submission|Update
53|Revision submitted|The revised draft for [Project Name] has been submitted for CS review.|[TASK ID] · Revision [Number]|View Submission|Update
54|Draft version replaced|A newer version has replaced the previous draft for [Project Name].|[TASK ID] · Draft [Version]|View Latest|Update
55|Draft withdrawn|Your draft for [Project Name] has been withdrawn from review.|[TASK ID] · Draft [Version]|Open Task|Attention
56|Submission incomplete|A required file is missing from your [Project Name] submission. Add it before resubmitting.|[TASK ID] · [Missing File / Format]|Add File|High
57|File format needs correction|One or more files for [Project Name] are not in the required format.|[TASK ID] · [Required Format]|Replace File|High
58|CS is reviewing your draft|Client Servicing has opened your [Project Name] submission and review is in progress.|[TASK ID] · Draft [Version]|View Task|Update
# Feedback & Revisions
59|New feedback from CS|Client Servicing added feedback to [Project Name]. Review every comment before updating the draft.|[TASK ID] · [Project Name]|Review Feedback|Action
60|CS feedback updated|Feedback on [Project Name] has changed. Review the latest comments before continuing.|[TASK ID] · [Project Name]|Review Changes|High
61|Revision required|[Project Name] needs revisions. Review CS feedback and submit an updated version.|[TASK ID] · Revision [Number]|Start Revision|High
62|Urgent revision required|The latest revision for [Project Name] has been marked High priority.|[TASK ID] · High|Review Now|Critical
63|Revision instructions changed|CS updated the revision direction for [Project Name]. Review the latest notes before continuing.|[TASK ID] · Revision [Number]|Review Instructions|High
64|Revision in progress|Your revision for [Project Name] is now marked In Progress.|[TASK ID] · Revision [Number]|Open Task|Update
65|Revision ready to submit|Your updated version for [Project Name] is ready for submission to CS.|[TASK ID] · Revision [Number]|Submit Revision|Action
66|Revision sent to CS|Your revised draft for [Project Name] has been sent for review.|[TASK ID] · Revision [Number]|View Submission|Update
67|Revision accepted by CS|Client Servicing accepted the latest revision for [Project Name].|[TASK ID] · Revision [Number]|View Task|Update
68|More revisions required|CS needs another update to [Project Name]. Review the new feedback before continuing.|[TASK ID] · Revision [Number]|Review Feedback|High
69|Feedback resolved|All currently assigned feedback items for [Project Name] are marked resolved.|[TASK ID] · [Project Name]|View Task|Update
70|Revision cycle escalated|[Project Name] has entered an escalation due to repeated revision cycles or unresolved feedback.|[TASK ID] · [ESC ID]|View Escalation|Critical
# QC & Compliance
71|QC review started|[Project Name] is now under Quality Control review.|[TASK ID] · QC|View QC Status|Update
72|QC passed|[Project Name] passed quality review and can continue to the next step.|[TASK ID] · QC Passed|View Task|Update
73|QC changes required|[Project Name] did not pass QC. Review the issues before resubmitting.|[TASK ID] · QC Failed|Review QC|High
74|Brand compliance issue|A brand compliance problem was found in [Project Name]. Correct it before the next submission.|[TASK ID] · [Brand] · [Severity]|Review Issue|Critical
75|Content compliance issue|Copy or content in [Project Name] needs correction before approval.|[TASK ID] · [Issue]|Review Issue|High
76|Asset quality issue|QC found a quality issue in one or more assets for [Project Name].|[TASK ID] · [Asset]|Fix Asset|High
77|AI output needs correction|An AI-generated component in [Project Name] failed a compliance check and needs manual correction.|[TASK ID] · [Route] · [Issue]|Review Output|Critical
78|QC correction required|QC has returned [Project Name] with required corrections.|[TASK ID] · [Project Name]|Start Correction|High
79|QC resubmission received|Your corrected version has been submitted back to QC.|[TASK ID] · [Project Name]|View Status|Update
80|QC cleared|The revised version of [Project Name] has now passed QC.|[TASK ID] · QC Passed|Continue|Update
81|Critical QC escalation|A critical quality or compliance issue has been escalated on [Project Name].|[TASK ID] · [ESC ID] · Critical|View Escalation|Critical
# Client Review & Delivery
82|Draft approved by CS|Client Servicing approved your draft for [Project Name]. It is ready for formal client delivery.|[TASK ID] · [Project Name]|View Task|Update
83|Draft sent to client|CS has formally shared your [Project Name] draft with the client for review.|[REQ ID] · [TASK ID] · Client Review|View Status|Update
84|Client viewed the draft|The client has opened the latest [Project Name] delivery.|[REQ ID] · Draft [Version]|View Task|Update
85|Client feedback received|The client has responded to [Project Name]. CS is reviewing the feedback and may send revisions.|[REQ ID] · [TASK ID]|View Feedback|Attention
86|Client revision requested|The client requested changes to [Project Name]. Review the feedback shared by CS.|[REQ ID] · [TASK ID] · Revision|Review Feedback|High
87|New client requirement|A new client requirement has been added to [Project Name]. Review the updated direction before continuing.|[REQ ID] · [TASK ID]|Review Change|High
88|Client approved the draft|[Project Name] has been approved by the client. Prepare any required final assets.|[REQ ID] · [TASK ID] · Approved|Prepare Final|Action
89|Client rejected the draft|The latest [Project Name] delivery was not approved. Wait for or review CS revision instructions.|[REQ ID] · [TASK ID]|Review Feedback|High
90|Prepare final assets|Client approval is complete. Package the final deliverables for [Project Name].|[TASK ID] · Final|Prepare Files|Action
91|Final assets submitted|Your final files for [Project Name] have been submitted to CS.|[TASK ID] · Final|View Submission|Update
92|Final files approved|CS approved the final asset package for [Project Name].|[TASK ID] · Final Approved|View Task|Update
93|Final delivery sent|CS has delivered the approved final files for [Project Name] to the client.|[REQ ID] · [TASK ID] · Final|View Status|Update
94|Client sign-off complete|The client has completed final sign-off for [Project Name].|[REQ ID] · [TASK ID] · Complete|View Task|Update
# Escalations & Blockers
95|Blocker sent to CS|Your blocker for [Project Name] has been recorded and shared with Client Servicing.|[TASK ID] · [Blocker]|View Blocker|Update
96|CS is reviewing your blocker|Client Servicing acknowledged the blocker affecting [Project Name].|[TASK ID] · [Blocker]|View Task|Update
97|Blocker resolved|The issue blocking [Project Name] has been resolved. Production can continue.|[TASK ID] · [Project Name]|Continue Work|Action
98|Task escalation created|An escalation has been created for [Project Name]. Review the reason and current owner.|[TASK ID] · [ESC ID] · [Severity]|View Escalation|High
99|Escalation needs your input|You have been added to [ESC ID] for [Project Name]. Review what action is required from you.|[ESC ID] · [TASK ID]|Review Escalation|High
100|Escalation severity increased|[ESC ID] for [Project Name] moved from [Old Severity] to [New Severity].|[ESC ID] · [New Severity]|Review Now|Critical
101|Client escalation affects your task|A client escalation is now affecting [Project Name]. Review CS instructions before continuing work.|[ESC ID] · [TASK ID]|Review Instructions|Critical
102|QC escalation affects your task|A QC escalation has been raised against [Project Name]. Corrective action may be required.|[ESC ID] · [TASK ID]|Review QC|Critical
103|Urgent escalation|[Project Name] has a critical escalation requiring immediate resource attention.|[ESC ID] · [TASK ID] · Critical|Open Now|Critical
104|Escalation resolved|[ESC ID] for [Project Name] is resolved.|[ESC ID] · Resolved|View Resolution|Update
105|Task ready after escalation|[Project Name] has returned to the normal workflow after escalation resolution.|[TASK ID] · [Project Name]|Continue Work|Action
# Completion & Resource Dashboard
106|Task approved|Your task for [Project Name] has been approved successfully.|[TASK ID] · Approved|View Task|Update
107|Task completed|[Project Name] has been marked complete. No further production action is required.|[TASK ID] · Completed|View Summary|Update
108|Completed task reopened|[Project Name] has been reopened. Review the new requirement before restarting work.|[TASK ID] · Reopened|Review Task|High
109|Task archived|[Project Name] has been archived and removed from your active task queue.|[TASK ID] · Archived|View History|Update
110|Your workload is high|Your active task load is currently high. Review priorities before accepting or starting additional work.|[Active Tasks] · [Utilisation]|View Workload|Attention
111|Availability updated|Your resource availability has changed to [Status].|[Resource Name] · [Status]|View Dashboard|Update
112|Capacity available|Your workload has reduced and you now have capacity for additional assigned work.|[Active Tasks] · [Availability]|View Dashboard|Update
113|Escalations need attention|You have active escalations connected to assigned work. Review them before continuing lower-priority tasks.|[Active Escalation Count]|View Escalations|High
114|Critical escalation load|One or more critical escalations require immediate attention on your assigned work.|[Critical Escalation Count]|Review Now|Critical
115|Task moved out of active work|[Project Name] is no longer part of your active production queue.|[TASK ID] · [New Status]|View Task|Update
`;

const ADMIN = `
# Dashboard & Action Queue
1|High-priority QC item waiting|A high-priority project has entered your QC Queue and needs review.|[Project Name] · [Submitted By] · [Priority]|Open QC Item|High
2|Critical QC action required|A critical submission is waiting in the QC Queue.|[Project Name] · [REQ ID] · Critical|Review Now|Critical
3|Unassigned work needs action|A request or task entered the unassigned queue and needs routing or resource ownership.|[Project Name] · [REQ ID] · [Priority]|Open Unassigned|High
4|Admin action is blocking progress|A project cannot continue until an admin review, QC decision or assignment is completed.|[Project Name] · [Required Action]|Take Action|High
5|Project at risk|[Project Name] is flagged At Risk and needs operational review.|[REQ ID] · [Owner]|Review Risk|High
6|Project overdue|[Project Name] has crossed its expected delivery commitment.|[REQ ID] · [Owner]|Open Project|Critical
7|Escalations need attention|Active escalations are in the attention range and should be reviewed.|[Active Escalation Count]|View Escalations|Attention
8|Critical escalation load|Active escalations have reached the critical range.|[Active Escalation Count]|Review Now|Critical
# Project & Request Oversight
9|Critical request needs oversight|A critical client request has entered the workflow and needs routing, ownership and timeline review.|[Organisation] · [REQ ID] · [Project Name]|Open Request|Critical
10|Request priority updated|[Project Name] moved from [Old Priority] to [New Priority].|[REQ ID] · [New Priority]|Review Request|Attention
11|Brief changed|The client updated the brief for [Project Name]. Review whether routing, resources or QC requirements are affected.|[REQ ID] · [Project Name]|Review Brief|High
12|Project created|A project has been created from [REQ ID] and is available for operational tracking.|[Organisation] · [Project Name] · [REQ ID]|Open Project|Update
13|Project status updated|[Project Name] moved from [Old Status] to [New Status].|[REQ ID] · [New Status]|View Project|Update
14|Project paused|[Project Name] has been paused. Review the reason and ownership before work continues.|[REQ ID] · [Reason]|Review Project|Attention
15|Project resumed|Work on [Project Name] has resumed.|[REQ ID] · [Project Name]|Track Project|Update
16|Project deliverables changed|The expected outputs or requirements changed for [Project Name].|[REQ ID] · [Change Type]|Review Impact|High
17|Project turnaround at risk|Current progress indicates [Project Name] may miss its expected turnaround.|[REQ ID] · [Owner]|Review Progress|High
18|Client delivery failed|A draft or final delivery for [Project Name] could not be sent successfully.|[REQ ID] · [Organisation]|Review Delivery|High
19|Project completed|[Project Name] has completed its workflow successfully.|[REQ ID] · [Organisation]|View Summary|Update
20|Project reopened|A completed or closed project has been reopened and needs operational action.|[REQ ID] · [Project Name]|Review Project|High
# Routing & Resource Assignment
21|Routes ready for review|Execution routes are available for [Project Name]. Review before assignment.|[REQ ID] · [Project Name]|Review Routes|Action
22|Route needs admin review|The suggested route requires manual confirmation before production assignment.|[REQ ID] · [Route]|Review Route|Action
23|Route selected|[Route Name] has been selected for [Project Name].|[REQ ID] · [Route Name]|View Route|Update
24|Execution route changed|[Project Name] moved from [Old Route] to [New Route]. Review resource and QC impact.|[REQ ID] · [New Route]|Review Change|High
25|AI route confidence low|The AI route for [Project Name] has a lower confidence score and needs review before continuing.|[REQ ID] · [Confidence]|Review Route|Attention
26|Route generation failed|Routes could not be generated for [Project Name].|[REQ ID] · [Mode]|Review Issue|High
27|Resource needed|[Project Name] has a selected route but no resource assigned.|[REQ ID] · [Route] · [Priority]|Assign Resource|Action
28|Resource assigned|[Resource Name] is now assigned to [Project Name].|[TASK ID] · [Resource Name]|Open Task|Update
29|Resource changed|[Project Name] moved from [Old Resource] to [New Resource].|[TASK ID] · [New Resource]|Review Task|Attention
30|Task became unassigned|The assigned resource was removed from [Project Name]. Reassign before production stalls.|[TASK ID] · [Project Name]|Assign Resource|High
31|Resource assignment failed|[Resource Name] could not be assigned to [Project Name].|[TASK ID] · [Resource Name]|Try Again|High
32|Resource workload high|[Resource Name] is at a high workload level. Review capacity before assigning additional work.|[Resource Name] · [Capacity %]|View Workload|Attention
33|Duplicate assignment prevented|The same task was prevented from being assigned to the same resource twice.|[TASK ID] · [Resource Name]|View Task|Update
# QC Queue & Quality Checks
34|New QC submission|A resource submitted [Project Name] for quality review.|[Project Name] · [Submitted By] · [Type]|Review Submission|Action
35|QC priority increased|A QC item has been raised to [New Priority].|[Project Name] · [Priority]|Open QC Item|High
36|QC approved|[Project Name] passed quality review and can continue to the next stage.|[Project Name] · [REQ ID]|Continue|Update
37|QC corrections required|[Project Name] was returned for corrections. Review the QC reason and assigned resource.|[TASK ID] · [Issue]|Review Corrections|High
38|Revision resubmitted to QC|A corrected version of [Project Name] is back in the QC Queue.|[TASK ID] · [Revision]|Review Again|Action
39|QC backlog is high|The number of pending QC items is above the preferred operating range.|[QC Queue Count]|Open QC Queue|High
40|QC review overdue|A QC submission has not been resolved within the expected review window.|[Project Name] · [QC Owner]|Review Item|High
41|QC turnaround is high|Average QC review time is above the expected range.|[Avg QC Time] · [Target]|View QC Performance|Attention
42|Brand compliance failed|[Project Name] failed a brand compliance check.|[TASK ID] · [Issue]|Review Issue|Critical
43|AI output compliance failed|An AI-generated component failed QC or compliance and needs correction.|[TASK ID] · [Route] · [Issue]|Review Output|Critical
44|Asset quality issue|QC found a visual, technical or output-quality issue in [Project Name].|[TASK ID] · [Asset]|Review Asset|High
45|Brief adherence issue|The submission does not fully follow the approved brief.|[TASK ID] · [Requirement]|Review Brief|High
46|Repeated QC failure|[Project Name] has failed QC repeatedly and needs closer operational review.|[TASK ID] · [Failure Count]|Review History|Critical
47|QC escalation raised|A quality or compliance issue has been escalated.|[ESC ID] · [Project Name] · [Severity]|Open Escalation|Critical
48|QC escalation resolved|The escalated QC issue for [Project Name] has been resolved.|[ESC ID] · [Project Name]|View Resolution|Update
# Resource & Designer Management
49|Resource is blocked|[Resource Name] marked [Project Name] as blocked and needs operational support.|[TASK ID] · [Blocker]|Review Blocker|High
50|Resource unavailable|The assigned resource is unavailable on [Project Name].|[TASK ID] · [Resource Name]|Reassign|High
51|Designer capacity is high|Designer / resource capacity is above the preferred range.|[Resource Name] · [Capacity %]|View Workload|High
52|Production capacity is critical|Available resource capacity is too low for the current workload.|[Team] · [Capacity %]|Rebalance Work|Critical
53|Task overdue|A resource task has crossed its deadline.|[TASK ID] · [Resource Name] · [Project Name]|Follow Up|High
54|First draft at risk|The first draft for [Project Name] may miss its expected turnaround.|[TASK ID] · [Resource Name]|Review Progress|High
55|Draft submitted for review|[Resource Name] submitted a draft for [Project Name].|[TASK ID] · [Draft Version]|Open Draft|Action
56|Revision submitted|A revised version of [Project Name] is ready for review.|[TASK ID] · [Revision Number]|Review Revision|Action
57|Resource needs input|[Resource Name] sent a question or production update requiring review.|[TASK ID] · [Project Name]|Open Chat|Attention
58|Resource escalation raised|A resource escalated a blocker or production concern.|[ESC ID] · [TASK ID] · [Resource Name]|View Escalation|High
59|Resource capacity recovered|Capacity for [Resource Name] is back within the preferred operating range.|[Resource Name] · [Capacity %]|View Workload|Update
# CS & Client Coordination
60|CS ownership changed|The CS owner for [Organisation] has changed.|[Organisation] · [Old CS] -> [New CS]|Review Ownership|Attention
61|Client updated the brief|The client made a new brief or requirement update that affects active work.|[Organisation] · [REQ ID]|Review Changes|High
62|Urgent client message|A client message on [Project Name] has been marked urgent or requires immediate action.|[Organisation] · [REQ ID]|Open Message|High
63|CS feedback added|Client Servicing added feedback for the resource on [Project Name].|[TASK ID] · [CS Owner]|View Feedback|Update
64|Draft approved internally|Client Servicing approved the draft and it is ready for formal client delivery.|[TASK ID] · [Project Name]|View Delivery Step|Update
65|Draft sent to client|[Project Name] has been formally delivered for client review.|[REQ ID] · [Organisation]|Track Review|Update
66|Client requested revision|The client requested changes to [Project Name].|[REQ ID] · [Revision Number]|Review Feedback|High
67|Client approved|[Project Name] has client approval and can progress to final delivery.|[REQ ID] · [Organisation]|Continue|Update
68|Final delivery ready|Final approved assets are ready for release to the client.|[REQ ID] · [Project Name]|Review Final|Action
# Attendance & Capacity
69|CS attendance affects coverage|Client Servicing attendance is below the expected coverage level.|[Present] · [Team Size]|Review Attendance|Attention
70|Designer attendance affects capacity|Designer / resource attendance is reducing production capacity.|[Present] · [Team Size]|Review Attendance|Attention
71|Critical resource absent|A key resource on a critical project is unavailable.|[Project Name] · [Resource Name]|Review Coverage|Critical
72|Attendance creates workload risk|Current attendance levels may affect delivery capacity.|[Team] · [Coverage %]|Review Workload|High
73|Leave overlap affects capacity|Planned absences overlap across active project coverage.|[Team] · [Affected Projects]|Review Coverage|Attention
74|Attendance coverage recovered|Attendance is back within the preferred operating range.|[Team] · [Coverage %]|View Attendance|Update
75|Attendance data needs review|Attendance information is incomplete or inconsistent for [Team].|[Team] · [Issue]|Review Data|High
# Escalations & Operational Risk
76|New escalation raised|A new escalation has been created and needs ownership.|[ESC ID] · [Project Name] · [Severity]|Open Escalation|High
77|Escalation assigned to you|You are responsible for coordinating [ESC ID].|[ESC ID] · [Project Name]|Take Action|High
78|Escalation needs an owner|[ESC ID] is open without an assigned owner.|[ESC ID] · [Severity]|Assign Owner|Critical
79|Escalation severity increased|[ESC ID] moved to [New Severity].|[ESC ID] · [New Severity]|Review Now|Critical
80|Client escalation received|A client escalated an issue on [Project Name].|[ESC ID] · [Organisation]|Review Escalation|Critical
81|QC escalation received|A quality or compliance issue has been escalated by QC.|[ESC ID] · [Project Name]|Review QC|Critical
82|Resource escalation received|A resource escalation is affecting production.|[ESC ID] · [TASK ID]|Review Issue|High
83|Compliance escalation|A brand, content or AI compliance issue requires admin action.|[ESC ID] · [Project Name] · [Issue]|Review Compliance|Critical
84|Escalation resolved|[ESC ID] is resolved and the affected workflow can continue.|[ESC ID] · Resolved|View Resolution|Update
85|Escalation reopened|A resolved escalation has been reopened and needs renewed action.|[ESC ID] · [Severity]|Open Escalation|High
# Reports & Performance
86|QC report ready|A refreshed QC performance report is available.|[Scope] · [Quality Score]|Open Report|Update
87|Project status report ready|A project status report is ready for operational review.|[Scope] · [Project Count]|Open Report|Update
88|Workload report ready|Resource and workload reporting is available for the selected team or period.|[Team] · [Capacity %]|Open Report|Update
89|Attendance report ready|Attendance reporting is ready for the selected team.|[Team] · [Coverage %]|Open Report|Update
90|Quality performance needs attention|A quality, brief-adherence or on-time-delivery metric fell below target.|[Metric] · [Value] · [Target]|Review Performance|High
91|Report generation failed|A requested admin report could not be generated.|[Report Name] · [Scope]|Retry Report|High
92|Data export ready|The requested operational export is available.|[Export Name] · [Scope]|Open Export|Update
# Settings & Access
93|QC checklist changed|A quality checklist or QC rule was updated and will affect future reviews.|[Checklist / Rule] · [Changed By]|Review Changes|Attention
94|Routing rule changed|A routing configuration affecting AI, CS, Hybrid or Human execution was updated.|[Rule] · [Changed By]|Review Routing|High
95|Escalation rule changed|An escalation threshold, status or ownership rule was updated.|[Rule] · [Changed By]|Review Rules|Attention
96|Notification settings updated|Your admin notification preferences have changed.|[Preference Set]|View Settings|Update
97|Operational integration failed|A connected integration failed and may affect admin workflow or reporting.|[Integration Name]|Review Integration|High
98|Your admin access changed|Your role, permissions or accessible areas were updated.|[Old Access] -> [New Access]|Review Access|Attention
99|System issue active|A live platform issue is affecting one or more admin workflows.|[Incident ID] · [Affected Area]|View Incident|Critical
`;

const SUPERADMIN = `
# Platform Overview & Health
1|Platform volume needs attention|Total incoming work has moved sharply above the normal operating range. Review capacity across CS, resources and QC before service levels are affected.|[Total Requests] · [Active Projects] · [Mode]|Review Capacity|Attention
2|SLA performance dropped|Platform on-time performance has fallen below the operating target. Review at-risk and overdue work by team and route.|[SLA %] · [Target %]|View SLA Report|High
3|More projects are at risk|The number of projects flagged At Risk has increased and needs system-wide review.|[At-Risk Count] · [Mode]|View At-Risk Projects|High
4|Overdue load is critical|Overdue work has reached a critical operating level. Prioritise blockers, owners and recovery actions.|[Overdue Count] · [Mode]|Review Overdue|Critical
5|Escalations need attention|Active compliance or operational escalations have entered the attention range.|[Active Escalation Count]|View Escalations|Attention
6|Critical escalation load|Active escalations have reached the critical range and require immediate management attention.|[Active Escalation Count]|Review Now|Critical
7|Unassigned work is building up|Unassigned requests or tasks are accumulating across the platform. Review routing and resource coverage.|[Unassigned Count] · [Team]|Open Unassigned|High
8|Execution mode configuration changed|A platform operating configuration was changed across AI, CS, Hybrid or Human execution. Review the affected workflow before new work is routed.|[Old Mode] -> [New Mode]|Review Configuration|Attention
# Client, Organisation & Membership
9|New client organisation created|A new organisation is live on UNAGENCY and ready for account ownership, membership and servicing setup.|[Organisation] · [ORG ID]|Open Organisation|Update
10|Client membership is active|[Organisation] is now active on [Plan Name]. Applicable project, resource and service limits are available.|[Organisation] · [Plan Name]|View Membership|Update
11|Client upgraded plan|[Organisation] moved to [New Plan]. Higher limits or service access may now apply to active work.|[Organisation] · [Old Plan] -> [New Plan]|Review Account|Update
12|Client downgraded plan|[Organisation] moved to [New Plan]. Review active projects and capacity against the new limits.|[Organisation] · [Old Plan] -> [New Plan]|Review Impact|High
13|Account ownership changed|The account manager for [Organisation] has changed. Confirm client coverage and active project ownership.|[Organisation] · [Old Manager] -> [New Manager]|View Account|Attention
14|Client contact updated|A client representative was added or updated for [Organisation].|[Organisation] · [Representative Name]|View Contact|Update
15|New client file uploaded|A new client representative, brand or reference file was uploaded to [Organisation]. Review it if active work depends on the update.|[Organisation] · [File Name]|View File|Attention
16|Organisation details changed|Business or organisation information for [Organisation] has been updated.|[Organisation] · [ORG ID]|Review Changes|Update
17|Client account paused|[Organisation] has been paused. Review active projects, resources and client commitments before further work continues.|[Organisation] · [Plan Name]|Review Account|High
18|Client account resumed|[Organisation] is active again and eligible work can continue.|[Organisation] · [Plan Name]|Open Account|Update
# Project & Request Operations
19|Critical request received|A critical-priority request has entered the platform and needs immediate ownership and routing.|[Organisation] · [Project Name] · [REQ ID]|Open Request|Critical
20|Request priority changed|[Project Name] moved from [Old Priority] to [New Priority]. Review the effect on routing and workload.|[REQ ID] · [New Priority]|Review Request|Attention
21|Project route changed|[Project Name] moved from [Old Route] to [New Route]. Review resource, cost and delivery implications.|[REQ ID] · [New Route]|Review Route|High
22|AI route needs review|The AI-led route for [Project Name] has a low confidence score and should not progress without review.|[REQ ID] · [Confidence]|Review Route|High
23|Routing failed|Creative routes could not be generated for [Project Name]. Review the brief, configuration or retry path.|[REQ ID] · [Mode]|Review Issue|High
24|Project is at risk|[Project Name] is now flagged At Risk because progress, capacity or quality is outside the expected range.|[Project Name] · [REQ ID] · [Owner]|Review Risk|High
25|Project is overdue|[Project Name] has crossed its delivery commitment. Review blockers and recovery ownership.|[Project Name] · [REQ ID] · [Owner]|Open Project|Critical
26|Project paused|[Project Name] has been paused. Review the reason and effect on resources, cost and client commitments.|[REQ ID] · [Reason]|View Project|Attention
27|Project resumed|Work on [Project Name] has resumed after a pause.|[REQ ID] · [Project Name]|Track Project|Update
28|Project scope changed|A significant brief, deliverable or scope change was made to [Project Name]. Review timing, route, cost and ownership.|[REQ ID] · [Change Type]|Review Impact|High
29|Project completed|[Project Name] completed the servicing and delivery workflow successfully.|[Organisation] · [REQ ID]|View Summary|Update
30|Completed project reopened|[Project Name] has been reopened after completion and needs new ownership or servicing action.|[REQ ID] · [Project Name]|Review Project|High
# Client Servicing Team & Account Coverage
31|Client servicing owner assigned|[CS Name] is now responsible for [Organisation].|[Organisation] · [CS Name]|View Account|Update
32|Client servicing ownership changed|[Organisation] moved from [Old CS] to [New CS]. Confirm handover across active work and client communication.|[Organisation] · [Old CS] -> [New CS]|Review Handover|Attention
33|Client account is unassigned|[Organisation] currently has no CS owner. Assign coverage before new or active work is affected.|[Organisation] · [ORG ID]|Assign CS|High
34|CS workload is high|[CS Name] is carrying a high active workload. Review account and project distribution.|[CS Name] · [Active Work] · [Capacity %]|View Workload|Attention
35|CS team capacity is critical|Client Servicing capacity is at a critical level and may affect response or project flow.|[CS Active] · [Capacity %]|Rebalance Team|Critical
36|CS action is blocking progress|A high-priority project is waiting on a Client Servicing action before it can continue.|[Project Name] · [REQ ID] · [CS Owner]|Take Action|Critical
37|Client servicing SLA issue|A CS-owned interaction or project stage has moved outside the expected service level.|[Organisation] · [CS Owner] · [REQ ID]|Review SLA|High
38|CS escalation raised|Client Servicing raised an escalation that may require management intervention.|[ESC ID] · [Project Name] · [CS Owner]|View Escalation|High
39|Client coverage needs reassignment|A CS absence is affecting active account or project coverage.|[CS Name] · [Affected Accounts]|Review Coverage|High
# Resource, Workload & Human Cost
40|Production task needs a resource|A task is ready for production but has no resource assigned.|[Project Name] · [TASK ID] · [Priority]|Assign Resource|High
41|Critical resource ownership changed|A critical task has been reassigned from [Old Resource] to [New Resource]. Review continuity and delivery risk.|[TASK ID] · [Project Name]|Review Task|Attention
42|Resource capacity is high|[Resource Name] is operating above the preferred workload range.|[Resource Name] · [Active Tasks] · [Capacity %]|View Workload|High
43|Workload distribution is uneven|Work is concentrated across a subset of resources while other capacity is available.|[Team] · [High Load] · [Available]|Rebalance Work|Attention
44|Assigned resource unavailable|[Resource Name] is unavailable on an active project. Review replacement or timeline impact.|[Project Name] · [TASK ID] · [Resource Name]|Reassign|High
45|Production blocker raised|[Resource Name] marked [Project Name] as blocked and management visibility is required.|[TASK ID] · [Blocker]|Review Blocker|High
46|First draft turnaround at risk|The first draft for [Project Name] is not tracking to the expected turnaround.|[TASK ID] · [Resource Name] · [Project Name]|Review Progress|High
47|Resource task overdue|A production task has crossed its committed deadline.|[TASK ID] · [Resource Name] · [Project Name]|Review Task|Critical
48|Human cost needs review|Human execution cost for [Project Name] is above the expected range.|[REQ ID] · [Human Cost] · [Route]|Review Cost|High
49|Human cost increased sharply|Human cost has increased materially across the selected team, service or period.|[Team / Service] · [Cost Change]|View Cost Analysis|Attention
50|Resource escalation raised|A resource has escalated a blocker, quality concern or delivery issue.|[ESC ID] · [TASK ID] · [Resource Name]|View Escalation|High
51|Duplicate assignment prevented|The same task was prevented from being assigned to the same resource twice. Review only if ownership should change.|[TASK ID] · [Resource Name]|View Task|Update
# QC, Quality & Compliance
52|Critical QC item waiting|A critical-priority submission entered the QC Queue and requires prompt review.|[Project Name] · [Submitted By] · [Priority]|Open QC Item|Critical
53|QC backlog needs attention|Pending QC submissions have built up beyond the preferred operating range.|[QC Queue Count]|Open QC Queue|High
54|QC turnaround is slowing|Average QC review time has moved above the expected operating range.|[Avg QC Time] · [Target]|View QC Performance|Attention
55|More QC work is being returned|The share of submissions sent back for correction has increased. Review recurring quality issues.|[Sent Back %] · [Period]|View Quality Report|Attention
56|Quality score dropped|The platform quality score has fallen below the target.|[Quality Score] · [Target]|Review Quality|High
57|Brief adherence dropped|Brief adherence is below the expected level across reviewed work.|[Brief Adherence %] · [Target]|Review Findings|High
58|On-time delivery quality dropped|On-time delivery performance has fallen below the quality target.|[On-Time %] · [Target]|View Report|High
59|Brand compliance failure|A project failed brand compliance checks and must be corrected before delivery.|[Project Name] · [REQ ID] · [Issue]|Review Failure|Critical
60|AI output failed compliance|An AI-generated component failed a compliance check and requires corrective review.|[Project Name] · [Route] · [Issue]|Review Output|Critical
61|Compliance issue requires action|Content or output is missing required compliance or regulatory treatment.|[Project Name] · [REQ ID] · [Issue]|Review Issue|Critical
62|Repeated quality failure|[Project Name] has failed QC more than once. Review the resource, brief and correction cycle.|[TASK ID] · [Failure Count]|Review History|High
63|Critical QC escalation|QC raised a critical escalation on [Project Name].|[ESC ID] · [TASK ID]|Open Escalation|Critical
64|QC review is overdue|A QC item has remained unresolved beyond its expected review window.|[Project Name] · [QC Owner]|Open QC Item|High
65|QC escalation resolved|A previously escalated quality or compliance issue has been resolved.|[ESC ID] · [Project Name]|View Resolution|Update
# Client Delivery & Approval
66|Client draft delivery failed|A formally approved draft could not be delivered to the client.|[Organisation] · [Project Name] · [REQ ID]|Review Delivery|High
67|Critical client feedback received|The client submitted high-impact feedback that may affect scope, quality or delivery.|[Organisation] · [REQ ID]|Review Feedback|High
68|Client requested revisions|The client requested changes to [Project Name]. Review the revision cycle and resource impact.|[REQ ID] · [Revision Number]|Review Revision|Attention
69|Approval cycle needs attention|The project is moving through an extended review / revision cycle and requires management visibility.|[REQ ID] · [Revision Count]|Review Cycle|High
70|Client approval received|[Project Name] has been approved by the client and can move to final delivery.|[REQ ID] · [Organisation]|View Project|Update
71|Final delivery is ready|Final approved assets for [Project Name] are ready for release to the client.|[REQ ID] · [Project Name]|Review Final|Action
72|Final delivery failed|Final assets for [Project Name] could not be delivered successfully.|[REQ ID] · [Organisation]|Review Issue|Critical
73|Project closed successfully|[Project Name] completed final delivery and is now closed.|[REQ ID] · [Organisation]|View Summary|Update
# Escalations & Risk
74|Critical escalation created|A new critical escalation requires management review.|[ESC ID] · [Project Name] · [Reason]|Open Escalation|Critical
75|Escalation has no owner|[ESC ID] is open without an assigned owner. Assign responsibility immediately.|[ESC ID] · [Severity]|Assign Owner|Critical
76|Escalation assigned to you|You are the management owner for [ESC ID]. Review the issue, stakeholders and current status.|[ESC ID] · [Project Name]|Take Action|Critical
77|Escalation severity increased|[ESC ID] moved from [Old Severity] to [New Severity].|[ESC ID] · [New Severity]|Review Now|Critical
78|Client escalation received|A client escalation has been raised on [Project Name].|[ESC ID] · [Organisation] · [REQ ID]|Review Escalation|Critical
79|Resource escalation received|A resource escalation is affecting production or delivery.|[ESC ID] · [TASK ID] · [Resource Name]|Review Issue|High
80|QC escalation received|QC escalated a quality or compliance issue that requires management visibility.|[ESC ID] · [Project Name]|Review QC|Critical
81|Account risk escalation|A membership, payment, cost or account condition is affecting active service.|[ESC ID] · [Organisation]|Review Account|High
82|Escalation resolved|[ESC ID] has been resolved and normal workflow can continue.|[ESC ID] · Resolved|View Resolution|Update
83|Escalation reopened|A previously resolved escalation has been reopened and needs renewed ownership.|[ESC ID] · [Severity]|Open Escalation|High
# Attendance & Team Administration
84|CS attendance affects coverage|Client Servicing attendance is below the level needed for current account coverage.|[Present] · [Team Size] · [Coverage %]|Review Attendance|High
85|Designer attendance affects capacity|Designer / resource attendance is reducing available production capacity.|[Present] · [Team Size] · [Capacity %]|Review Attendance|High
86|Critical project coverage issue|A key resource on a critical project is absent or unavailable.|[Project Name] · [Resource Name] · [TASK ID]|Review Coverage|Critical
87|Attendance-driven capacity risk|Current attendance is likely to affect delivery capacity across one or more teams.|[Team] · [Capacity Impact]|Review Workload|High
88|Leave overlap needs review|Multiple planned absences are affecting capacity for active work.|[Team] · [Affected Dates / Projects]|Review Coverage|Attention
89|Team member added|A new member has been added to an operational team.|[Name] · [Role] · [Team]|View Team|Update
90|Team member removed|[Name] has been removed from [Team]. Review ownership of any active work.|[Name] · [Team]|Review Work|Attention
91|Team access updated|Role or access permissions changed for [Name].|[Name] · [Old Role] -> [New Role]|Review Access|Attention
# Finance, Revenue, Cost & Margin
92|Client payment failed|A client payment failed and may affect account status or active services.|[Organisation] · [Plan]|Review Billing|High
93|Client payment confirmed|Payment for [Organisation] was processed successfully.|[Organisation] · [Plan]|View Account|Update
94|Client plan expired|[Organisation] is no longer active under its previous plan. Review ongoing work and account status.|[Organisation] · [Plan]|Review Account|High
95|Invoice ready|A new invoice has been generated for [Organisation].|[Organisation] · [Invoice ID]|View Invoice|Update
96|Refund issued|A refund has been initiated for [Organisation].|[Organisation] · [Amount / Reference]|View Finance|Update
97|Revenue needs attention|Revenue performance is below the expected range for the selected account, service or period.|[Scope] · [Revenue] · [Target]|Review Revenue|Attention
98|Project cost is above budget|[Project Name] has exceeded its expected cost range.|[REQ ID] · [Cost] · [Budget]|Review Cost|High
99|Margin needs review|Margin for [Project Name] or [Organisation] has fallen below the operating threshold.|[Scope] · [Margin %] · [Target]|Review Margin|High
100|Negative project margin|[Project Name] is currently operating at a negative margin and requires immediate review.|[REQ ID] · [Margin] · [Cost]|Review Now|Critical
101|Finance data mismatch|Revenue, cost or margin data does not reconcile for the selected account or project.|[Organisation / REQ ID] · [Metric]|Review Data|High
# Reports & Performance
102|SLA report ready|A refreshed SLA performance report is available for review.|[Scope] · [SLA %]|Open Report|Update
103|Quality report needs attention|The latest quality report contains a metric outside the expected range.|[Quality Metric] · [Value]|Review Report|Attention
104|Workload report flags capacity risk|The workload report identifies one or more teams or resources above preferred capacity.|[Team / Resource] · [Capacity %]|Review Workload|High
105|Attendance report flags coverage risk|Attendance reporting shows a potential operational coverage issue.|[Team] · [Coverage %]|Review Attendance|Attention
106|Finance report ready|Revenue, cost and margin reporting is available for the selected scope.|[Scope] · [Period]|Open Finance Report|Update
107|Report generation failed|A requested operational or financial report could not be generated.|[Report Name] · [Scope]|Retry Report|High
108|Data export ready|The requested platform data export is ready for review or download.|[Export Name] · [Scope]|Open Export|Update
# Settings & System Control
109|New branch created|A new operational branch has been created in the backend configuration.|[Branch Name] · [Owner]|Review Branch|Update
110|Branch settings changed|Settings for [Branch Name] were changed. Review routing, access or reporting impact.|[Branch Name] · [Changed By]|Review Changes|Attention
111|Routing rules changed|Rules affecting AI, CS, Hybrid or Human routing were updated.|[Configuration] · [Changed By]|Review Routing|High
112|QC settings changed|A quality checklist, QC rule or review configuration was updated.|[QC Configuration] · [Changed By]|Review QC Settings|Attention
113|Escalation configuration changed|Escalation thresholds, ownership or handling rules were changed.|[Rule / Threshold] · [Changed By]|Review Rules|High
114|Integration issue|A connected operational integration failed and may affect workflow or reporting.|[Integration Name]|Review Integration|High
115|Platform incident active|A live system issue is affecting backend operations.|[Incident ID] · [Affected Area]|View Incident|Critical
116|System access configuration changed|A platform setting or privileged access configuration was updated.|[Setting / Role] · [Changed By]|Review Audit|Attention
`;

const PRIORITIES: readonly StaffPriority[] = ["Update", "Action", "Attention", "High", "Critical"];

function parse(role: StaffRole, source: string): Map<number, StaffNotificationTemplate> {
  const rows = new Map<number, StaffNotificationTemplate>();
  let section = "";
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      section = line.slice(1).trim();
      continue;
    }
    const [row, title, description, context, cta, priority] = line.split("|");
    if (!PRIORITIES.includes(priority as StaffPriority)) {
      throw new Error(`staff catalog ${role} row ${row}: bad priority "${priority}"`);
    }
    rows.set(Number(row), {
      role,
      row: Number(row),
      section,
      title,
      description,
      context,
      cta,
      priority: priority as StaffPriority,
    });
  }
  return rows;
}

export const STAFF_NOTIFICATION_CATALOG: Record<StaffRole, Map<number, StaffNotificationTemplate>> = {
  cs: parse("cs", CS),
  resource: parse("resource", RESOURCE),
  admin: parse("admin", ADMIN),
  superadmin: parse("superadmin", SUPERADMIN),
};

export function staffTemplate(role: StaffRole, row: number): StaffNotificationTemplate {
  const tpl = STAFF_NOTIFICATION_CATALOG[role].get(row);
  if (!tpl) throw new Error(`No staff notification ${role} #${row}`);
  return tpl;
}

export type StaffVars = Readonly<Record<string, string | number | null | undefined>>;

function value(vars: StaffVars, key: string): string | undefined {
  const v = vars[key];
  if (v === null || v === undefined) return undefined;
  const s = String(v).trim();
  return s ? s : undefined;
}

/** Fill [Placeholders]; unresolved ones fall back to a neutral word. */
export function renderStaffText(text: string, vars: StaffVars): string {
  return text.replace(/\[([^\]]+)\]/g, (_, key: string) => {
    const hit = value(vars, key);
    if (hit) return hit;
    if (/project/i.test(key)) return "the project";
    if (/organisation/i.test(key)) return "the client";
    if (/client name/i.test(key)) return "The client";
    if (/resource/i.test(key)) return "The resource";
    return "—";
  });
}

/** Context line: drop " · " segments whose placeholders are unresolved. */
export function renderStaffContext(context: string, vars: StaffVars): string {
  return context
    .split(" · ")
    .map((segment) => {
      let missing = false;
      const out = segment.replace(/\[([^\]]+)\]/g, (_, key: string) => {
        const hit = value(vars, key);
        if (!hit) missing = true;
        return hit ?? "";
      });
      return missing ? "" : out.trim();
    })
    .filter(Boolean)
    .join(" · ");
}
