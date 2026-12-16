// safeSocket.js
// One party server runs every room (and the Christmas page) in a single
// process, so an exception thrown inside any socket handler must not take
// the whole server down. guardHandlers wraps every handler registered on a
// socket after it is called: a throw is logged and that one event is
// dropped, and everything else keeps running.
//
// Payload-less emits are covered too: many handlers destructure their
// payload (`({ code }) => ...`), which throws on `undefined`.

function guardHandlers(socket, log = console.error) {
  const originalOn = socket.on.bind(socket);
  socket.on = (event, handler) => {
    if (typeof handler !== "function") return originalOn(event, handler);
    return originalOn(event, function guarded(...args) {
      try {
        const result = handler.apply(this, args);
        if (result && typeof result.catch === "function") {
          result.catch((err) => log(`[socket] "${event}" handler failed:`, err));
        }
        return result;
      } catch (err) {
        log(`[socket] "${event}" handler failed:`, err);
        return undefined;
      }
    });
  };
  return socket;
}

module.exports = { guardHandlers };
