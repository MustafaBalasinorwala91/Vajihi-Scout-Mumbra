module.exports = ({ config }) => {
    const isPushTest = process.env.VAJIHI_PUSH_TEST === 'true';

    if (!isPushTest) {
        return config;
    }

    return {
        ...config,
        name: 'Vajihi Scout (Test)',
        version: '4.2.0',
        updates: {
            ...config.updates,
            enabled: false,
        },
        plugins: [
            ...(config.plugins || []),
            [
                'expo-build-properties',
                {
                    android: {
                        usesCleartextTraffic: true,
                    },
                },
            ],
        ],
    };
};