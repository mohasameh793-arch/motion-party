# Motion Party

A living-room motion game. Open the link on the TV (it shows a QR code), scan it with one phone, stand the phone under the TV, and play with your whole body. Up to 4 players.

- The TV runs the game in its browser; the phone runs the body tracking and connects to the TV directly (WebRTC, introduced by the free PeerJS broker).
- First join downloads the body models once (~200 MB), then the phone keeps them.

Run locally: `npm install`, then `npm run dev`, open `http://127.0.0.1:5173/?tv`.

Body models: [RTMPose / RTMW and YOLOX from OpenMMLab](https://github.com/open-mmlab/mmpose) (Apache-2.0), converted to ONNX.
