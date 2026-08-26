#!/bin/bash
cd /mnt/nvme/pi5_projects/inkos/_harvest_test
export INKOS_PROJECT_ROOT=/mnt/nvme/pi5_projects/inkos/_harvest_test
export INKOS_STUDIO_PORT=4569
exec /home/laksumi7/.nvm/versions/node/v24.15.0/bin/node /mnt/nvme/pi5_projects/inkos/packages/studio/dist/api/index.js
