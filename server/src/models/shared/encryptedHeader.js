// A list is used instead of a Map because Mongoose maps reject legal header
// names that contain "." or start with "$".
export const encryptedHeader = {
  _id: false,
  name: { type: String, required: true },
  encryptedValue: { type: String, required: true },
};
