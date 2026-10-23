export {
  MAX_EMAIL_ATTEMPTS,
  backoffMs,
  enqueueEmailJob,
  hashEmail,
  issueUnsubscribeToken,
  jobFromEvent,
  processEmailJobs,
  readUnsubscribeToken,
  registerMailConsumers,
  unsubscribeByToken,
  type EmailTemplateName,
  type NewEmailJob,
} from "./service";
export { EMAIL_JOB_STATUSES, emailJobs } from "./schema";
