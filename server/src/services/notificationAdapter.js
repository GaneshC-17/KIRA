import { enqueueOutboxEvent } from "./outboxWorker.js";

/**
 * Adapter seam for external notifications (Twilio SMS, 112 CAD, Hospital alerts, Commuter pushes).
 * Writes asynchronously to OutboxEvent so SOS/dispatch requests never block on third-party APIs.
 * The outbox worker processes pending events with exponential backoff & DEAD_LETTER handling.
 */
export async function dispatchNotification({
  incidentId,
  channel,
  recipient,
  payload,
  idempotencyKey,
}) {
  const key = idempotencyKey || `${incidentId}:${channel}:${recipient}`;
  return enqueueOutboxEvent({
    incidentId,
    channel,
    recipient,
    payload,
    idempotencyKey: key,
  });
}

export async function notifyOnIncidentCreated(incident, user) {
  const events = [];
  const contacts = Array.isArray(user?.emergencyContacts) ? user.emergencyContacts : [];

  if (contacts.length > 0) {
    for (let idx = 0; idx < contacts.length; idx++) {
      const contact = contacts[idx];
      events.push(
        await dispatchNotification({
          incidentId: incident._id,
          channel: "FAMILY_SMS",
          recipient: `${contact.name} (${contact.phone})`,
          idempotencyKey: `${incident._id}:FAMILY_SMS:${idx}`,
          payload: {
            message: `SOS alert triggered by ${user.name}. Track live at /track/${incident.trackingToken}`,
            severity: incident.severity,
            coordinates: incident.location.coordinates,
            trackingToken: incident.trackingToken,
          },
        })
      );
    }
  } else {
    events.push(
      await dispatchNotification({
        incidentId: incident._id,
        channel: "FAMILY_SMS",
        recipient: "Emergency Contact (none configured)",
        idempotencyKey: `${incident._id}:FAMILY_SMS:default`,
        payload: {
          message: `SOS alert triggered by ${user.name}. Track live at /track/${incident.trackingToken}`,
          trackingToken: incident.trackingToken,
        },
      })
    );
  }

  events.push(
    await dispatchNotification({
      incidentId: incident._id,
      channel: "POLICE_CAD",
      recipient: "112_CAD_ADAPTER",
      idempotencyKey: `${incident._id}:POLICE_CAD`,
      payload: {
        incidentId: incident._id.toString(),
        reporterName: user.name,
        severity: incident.severity,
        triggerSource: incident.triggerSource,
        coordinates: incident.location.coordinates,
      },
    })
  );

  return events;
}

export async function notifyHospitalOnDispatch(incident, hospital, ambulance) {
  if (!hospital) return null;
  return dispatchNotification({
    incidentId: incident._id,
    channel: "HOSPITAL_ALERT",
    recipient: hospital.name,
    idempotencyKey: `${incident._id}:HOSPITAL_ALERT:${hospital._id}`,
    payload: {
      hospitalName: hospital.name,
      ambulanceCode: ambulance.code,
      etaSeconds: incident.etaSeconds,
      trackingToken: incident.trackingToken,
      severity: incident.severity,
    },
  });
}
