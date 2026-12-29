import { NotificationLog } from "../models/NotificationLog.js";

/**
 * Adapter seam for external notifications (Twilio SMS, 112 CAD, Hospital alerts, Commuter pushes).
 * Records every attempt honestly in NotificationLog with status "SIMULATED".
 */
export async function dispatchNotification({ incidentId, channel, recipient, payload }) {
  return NotificationLog.create({
    incidentId,
    channel,
    recipient,
    payload,
    status: "SIMULATED",
    attempts: 1,
    errorMessage: null,
  });
}

export async function notifyOnIncidentCreated(incident, user) {
  const logs = [];
  const contacts = Array.isArray(user?.emergencyContacts) ? user.emergencyContacts : [];

  if (contacts.length > 0) {
    for (const contact of contacts) {
      const log = await dispatchNotification({
        incidentId: incident._id,
        channel: "FAMILY_SMS",
        recipient: `${contact.name} (${contact.phone})`,
        payload: {
          message: `SOS alert triggered by ${user.name}. Track live at /track/${incident.trackingToken}`,
          severity: incident.severity,
          coordinates: incident.location.coordinates,
          trackingToken: incident.trackingToken,
        },
      });
      logs.push(log);
    }
  } else {
    logs.push(
      await dispatchNotification({
        incidentId: incident._id,
        channel: "FAMILY_SMS",
        recipient: "Emergency Contact (none configured)",
        payload: {
          message: `SOS alert triggered by ${user.name}. Track live at /track/${incident.trackingToken}`,
          trackingToken: incident.trackingToken,
        },
      })
    );
  }

  logs.push(
    await dispatchNotification({
      incidentId: incident._id,
      channel: "POLICE_CAD",
      recipient: "112_CAD_ADAPTER",
      payload: {
        incidentId: incident._id.toString(),
        reporterName: user.name,
        severity: incident.severity,
        triggerSource: incident.triggerSource,
        coordinates: incident.location.coordinates,
      },
    })
  );

  return logs;
}

export async function notifyHospitalOnDispatch(incident, hospital, ambulance) {
  if (!hospital) return null;
  return dispatchNotification({
    incidentId: incident._id,
    channel: "HOSPITAL_ALERT",
    recipient: hospital.name,
    payload: {
      hospitalName: hospital.name,
      ambulanceCode: ambulance.code,
      etaSeconds: incident.etaSeconds,
      trackingToken: incident.trackingToken,
      severity: incident.severity,
    },
  });
}
