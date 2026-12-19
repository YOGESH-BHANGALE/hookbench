// An inclusive range of HTTP status codes, for example 200 to 299.
export const statusRange = {
  _id: false,
  min: { type: Number, required: true },
  max: { type: Number, required: true },
};
