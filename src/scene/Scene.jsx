import { memo, useEffect, useRef } from "react";
import { pageArrived } from "../pages";
import { setStage } from "../lib/egg";

// React's only part in the scene: it says which figure belongs to the current page.
export const Scene = memo(function Scene({ figure, isMobile }) {
  const rootRef = useRef(null);
  const sceneRef = useRef(null);
  const wantRef = useRef(null);
  wantRef.current = [figure, isMobile];

  useEffect(() => {
    let gone = false;
    // The first page comes first; only then the 3D code
    pageArrived(figure).then(() => import("./engine")).then(({ createScene }) => {
      if (gone) return;
      sceneRef.current = createScene(rootRef.current);
      sceneRef.current.show(...wantRef.current);
      setStage(sceneRef.current);
    }).catch((e) => console.warn("Scene load:", e));
    return () => { gone = true; setStage(null); sceneRef.current?.destroy(); sceneRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { sceneRef.current?.show(figure, isMobile); }, [figure, isMobile]);

  return <div ref={rootRef} data-scene="" style={{ display: "contents" }} />;
});
